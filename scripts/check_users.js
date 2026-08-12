require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/user');

async function main(){
  try{
    const uri = process.env.ATLASDB_URL;
    if(!uri){
      console.error('ATLASDB_URL not found in .env');
      process.exit(1);
    }
    await mongoose.connect(uri, {useNewUrlParser: true, useUnifiedTopology: true});
    console.log('Connected to DB:', mongoose.connection.name);

    const ownerCount = await User.countDocuments({ role: 'owner' });
    const guestCount = await User.countDocuments({ role: 'guest' });
    const adminCount = await User.countDocuments({ role: 'admin' });
    const noRoleCount = await User.countDocuments({ $or: [{ role: { $exists: false } }, { role: null }] });

    console.log('Counts:');
    console.log(' owners:', ownerCount);
    console.log(' guests:', guestCount);
    console.log(' admins:', adminCount);
    console.log(' no role (old docs):', noRoleCount);

    const sampleOwners = await User.find({ role: 'owner' }).limit(5).select('username email firstName lastName verified').lean();
    const sampleGuests = await User.find({ role: 'guest' }).limit(5).select('username email firstName lastName').lean();

    console.log('\nSample owners:', sampleOwners);
    console.log('\nSample guests:', sampleGuests);

    await mongoose.disconnect();
    process.exit(0);
  } catch(err){
    console.error('Error:', err);
    process.exit(1);
  }
}

main();
