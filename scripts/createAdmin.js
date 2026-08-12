const mongoose = require('mongoose');
const User = require('../models/user');

async function run() {
  const dbUrl = process.env.ATLASDB_URL || 'mongodb://127.0.0.1:27017/wanderlust';
  await mongoose.connect(dbUrl);
  const email = process.argv[2] || 'admin@example.com';
  const password = process.argv[3] || 'StrongPassword123!';
  const exists = await User.findOne({ email });
  if (exists) {
    console.log('Admin already exists:', exists.email);
    process.exit(0);
  }
  const admin = new User({
    email,
    username: 'admin',
    firstName: 'Site',
    lastName: 'Admin',
    role: 'admin',
    isAdmin: true,
    verified: true
  });
  await User.register(admin, password);
  console.log(`Admin created: ${email} / ${password}`);
  process.exit(0);
}

run().catch(err => { console.error(err); process.exit(1); });
