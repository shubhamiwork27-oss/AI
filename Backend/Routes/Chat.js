import express from "express";
import Thread from "../Model/Threads.js";
import { createGeminiInteraction } from "../Utils/OpenAI.js";

const router = express.Router();

//test
router.post("/test" , async(req,res) => {
    try{
        const thread = new Thread({
            threadId:"asdfg",
            title:"Testing my new Thread"
        });

        const response = await thread.save();
        res.send(response);
    }catch(err){
        console.log(`error is ${err}`);
        res.status(500).json({error: "Failed to save in DB"})
    }
})

//get all the threads
router.get("/thread" , async(req,res) => {
    try {
        const threads = await Thread.find({})
            .select("threadId title createdAt updatedAt")
            .sort({updatedAt: -1});
        //descending order of updatedAt...most recent data on top
        res.json(threads);
    }catch(err){
        console.log(err);
        res.status(500).json({error: "Failed to fetch threads"});
    }
});

//send INFO about a particular thread
router.get("/thread/:threadId", async(req,res)=>{
    const {threadId} = req.params;

    try{
        const thread = await Thread.findOne({threadId});

        if(!thread) {
            return res.status(404).json({error:"Thread not Found"});
        }

        res.json(thread.messages);
    } catch(err) {
        console.log(err);
        res.status(500).json({error: "Failed to fetch chat"});
    }
});

//delete thread RED ALERT
router.delete("/thread/:threadId", async(req,res) => {
    const {threadId} = req.params;

    try{
        const deletedThread = await Thread.findOneAndDelete({threadId});

        if(!deletedThread) {
            return res.status(404).json({error: "Thread not found"});
        }

        res.status(200).json({success : "Thread deleted successfully"});
    }catch(err){
        console.log(err);
        res.status(500).json({error: "Failed to delete thread"});
    }
});

router.post("/chat", async(req,res) => {
    const rawThreadId = req.body?.threadId;
    const rawMessage = req.body?.message;
    const model = req.body?.model;

    const threadId = typeof rawThreadId === "string" ? rawThreadId.trim() : "";
    const message = typeof rawMessage === "string" ? rawMessage.trim() : "";

    if(!threadId || !message) {
        return res.status(400).json({error: "missing required fields"});
    }

    try{
        let thread = await Thread.findOne({threadId});

        if(!thread){
            //create new thread in DB 
            thread = new Thread({
                threadId,
                title: message.slice(0, 60),
                messages: [{role: "user", content: message}]
            });
        }else{
            thread.messages.push({role: "user", content: message});
        }

        const { reply: assistantReply, interactionId } = await createGeminiInteraction(
            thread.lastInteractionId ? message : thread.messages,
            {
                model,
                previousInteractionId: thread.lastInteractionId || null,
            }
        );

        thread.messages.push({role: "assistant" , content: assistantReply });
        if (interactionId) {
            thread.lastInteractionId = interactionId;
        }
        thread.updatedAt = new Date();

        await thread.save();
        res.json({reply: assistantReply, threadId: thread.threadId, title: thread.title});
    } catch(err) {
        console.log(err);
        res.status(500).json({error: "Something went wrong", details: err.message});
    }
})



export default router; 




