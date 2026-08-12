const User = require('../models/user');
const Booking = require('../models/booking');
const Listing = require('../models/listing');
const AuditLog = require('../models/AuditLog');

module.exports.usersIndex = async (req, res) => {
  const { role, q, page = 1 } = req.query;
  const perPage = 20;
  const filter = {};
  if (role && ['owner', 'guest', 'admin'].includes(role)) filter.role = role;
  if (q) {
    filter.$or = [
      { email: { $regex: q, $options: 'i' } },
      { username: { $regex: q, $options: 'i' } },
      { firstName: { $regex: q, $options: 'i' } },
      { lastName: { $regex: q, $options: 'i' } }
    ];
  }

  const users = await User.find(filter)
    .select('username email firstName lastName role verified isAdmin isSuspended violationCount createdAt')
    .skip((page - 1) * perPage)
    .limit(perPage)
    .lean();

  const total = await User.countDocuments(filter);
  res.render('users/admin-users', { users, page: Number(page), perPage, total, q, role });
};

module.exports.userShow = async (req, res) => {
  const { id } = req.params;
  const user = await User.findById(id).populate('properties').lean();
  if (!user) {
    req.flash('error', 'User not found');
    return res.redirect('/admin/users');
  }
  const listings = await Listing.find({ owner: user._id }).lean();
  const bookings = await Booking.find({ user: user._id }).populate('listing').lean();
  const auditLogs = await AuditLog.find({ targetUserId: user._id }).populate('adminId').sort('-createdAt').lean();
  res.render('users/admin-user', { user, listings, bookings, auditLogs });
};

module.exports.suspendUser = async (req, res) => {
  const { id } = req.params;
  const { days = 7, reason = 'Violation' } = req.body;
  const user = await User.findById(id);
  if (!user) {
    req.flash('error', 'User not found');
    return res.redirect('/admin/users');
  }
  const until = new Date();
  until.setDate(until.getDate() + Number(days));
  user.isSuspended = true;
  user.suspendedUntil = until;
  user.violationCount = (user.violationCount || 0) + 1;
  await user.save();

  await AuditLog.create({ adminId: req.user._id, targetUserId: user._id, action: 'suspend', reason, meta: { days } });
  req.flash('success', `User suspended for ${days} days`);
  res.redirect(`/admin/users/${id}`);
};

module.exports.unsuspendUser = async (req, res) => {
  const { id } = req.params;
  const user = await User.findById(id);
  if (!user) {
    req.flash('error', 'User not found');
    return res.redirect('/admin/users');
  }
  user.isSuspended = false;
  user.suspendedUntil = null;
  await user.save();

  await AuditLog.create({ adminId: req.user._id, targetUserId: user._id, action: 'unsuspend' });
  req.flash('success', 'User unsuspended');
  res.redirect(`/admin/users/${id}`);
};
