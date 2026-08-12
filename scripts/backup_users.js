require('dotenv').config();
const mongoose = require('mongoose');
const fs = require('fs');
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

    const users = await User.find({}).lean();
    const outPath = 'backup_users.json';
    fs.writeFileSync(outPath, JSON.stringify(users, null, 2));
    console.log(`Exported ${users.length} users to ${outPath}`);

    await mongoose.disconnect();
    process.exit(0);
  } catch(err){
    console.error('Error:', err);
    process.exit(1);
  }
}

main();
