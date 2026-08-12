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
    await mongoose.connect(uri);
    console.log('Connected to DB:', mongoose.connection.name);

    const missingBefore = await User.countDocuments({ $or: [{ role: { $exists: false } }, { role: null }] });
    console.log('Documents missing role before migration:', missingBefore);

    if(missingBefore === 0){
      console.log('No documents to update.');
      await mongoose.disconnect();
      process.exit(0);
    }

    const res = await User.updateMany({ $or: [{ role: { $exists: false } }, { role: null }] }, { $set: { role: 'guest' } });
    console.log('Matched:', res.matchedCount, 'Modified:', res.modifiedCount);

    const missingAfter = await User.countDocuments({ $or: [{ role: { $exists: false } }, { role: null }] });
    console.log('Documents missing role after migration:', missingAfter);

    await mongoose.disconnect();
    process.exit(0);
  } catch(err){
    console.error('Error:', err);
    process.exit(1);
  }
}

main();
