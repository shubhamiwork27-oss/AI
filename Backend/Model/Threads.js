import mongoose from "mongoose";

const stepSchema = new mongoose.Schema(
  {
    id: String,
    name: String,
    arguments: mongoose.Schema.Types.Mixed,
    status: String,
    durationMs: Number,
    result: mongoose.Schema.Types.Mixed,
    error: String,
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema({
    role:{
        type:String,
        enum:["user","assistant"],
        required:true
    },
    content:{
        type:String,
        required:true
    },
    steps:{
        type:[stepSchema],
        default:undefined
    },
    timestamp:{
        type: Date,
        default : Date.now
    }
});

const ThreadSchema = new mongoose.Schema({
    threadId: {
        type: String,
        required: true,
        unique: true
    },
    title:{
        type: String,
        default:"New Chat"
    },
    messages:[messageSchema],
    lastInteractionId: {
        type: String,
        default: null
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
});

export default mongoose.model("Thread",ThreadSchema)
