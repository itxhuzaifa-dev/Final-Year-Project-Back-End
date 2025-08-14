// models/chat.js
import mongoose from 'mongoose';

const chatSchema = new mongoose.Schema({
    sender: { type: String, required: true, enum: ['user', 'bot'] },
    message: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
    sessionId: { type: String, required: true },
});

const Chat = mongoose.model("Chat", chatSchema);
export default Chat; // Use export default