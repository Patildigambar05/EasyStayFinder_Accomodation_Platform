const mongoose = require('mongoose');
const { Schema } = mongoose;

const aiUsageLogSchema = new Schema({
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    endpoint: { type: String, required: true, index: true },
    model: { type: String, required: true },
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
    totalTokens: { type: Number, default: 0 },
    costEstimateUsd: { type: Number, default: 0 },
    success: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now, index: true }
});

module.exports = mongoose.model('AiUsageLog', aiUsageLogSchema);
