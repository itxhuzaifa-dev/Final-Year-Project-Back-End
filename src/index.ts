// ===================================================================
//  IMPORTS & INITIAL SETUP
// ===================================================================
import express, { Request, Response } from "express";
import cors from "cors";
import dotenv from "dotenv";
import mongoose from "mongoose";
import http from "http";
import { Server, Socket } from "socket.io";
import { v2 as cloudinary } from "cloudinary";
import { GoogleGenerativeAI } from "@google/generative-ai";

// CORRECTED: Imports from your own files must include the .js extension for ES Modules
import Restaurant from "./models/restaurant";
import Chat from "./models/chat";
import myUserRoute from "./routes/MyUserRoute";
import myRestaurantRoute from "./routes/MyRestaurantRoute";
import restaurantRoute from "./routes/RestaurantRoute";
import orderRoute from "./routes/OrderRoute";

dotenv.config();

// ===================================================================
//  TYPE DEFINITIONS FOR SOCKET.IO
// ===================================================================
interface ServerToClientEvents {
  receiveMessage: (data: { sender: 'bot'; message: string }) => void;
}
interface ClientToServerEvents {
  sendMessage: (data: { message: string; sessionId: string }) => void;
}

// ===================================================================
//  CONFIGURATIONS
// ===================================================================
const app = express();
const server = http.createServer(app);

// --- Database Connection ---
// if (!process.env.MONGODB_CONNECTION_STRING) {
//   throw new Error("FATAL ERROR: MONGODB_CONNECTION_STRING is not defined in .env file.");
// }
mongoose
    .connect(process.env.MONGODB_CONNECTION_STRING  as string || "mongodb+srv://huzaifa:FxoSfAVqRRWNwdaw@cluster0.t5ohj2x.mongodb.net/")
    .then(() => console.log("Connected to database!"));

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME || "dgimdec4z",
    api_key: process.env.CLOUDINARY_API_KEY || "845618248517186",
    api_secret: process.env.CLOUDINARY_API_SECRET || "28Z1iPy89PJGQ6-l95dj2RRulSw",
});


// --- Socket.IO Configuration with Types ---
const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
  cors: {
    origin: "http://localhost:5173", // Your frontend URL
    methods: ["GET", "POST"],
  },
});

// --- Google AI Configuration ---
// if (!process.env.GOOGLE_API_KEY) {
//   throw new Error("FATAL ERROR: GOOGLE_API_KEY is not defined in .env file.");
// }
const genAI = new GoogleGenerativeAI("AIzaSyAUhXaGAu5TgHhcB9Gy5LbhGkypD4g__U4");
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

// ===================================================================
//  MIDDLEWARE & API ROUTES
// ===================================================================
app.use(cors());
app.use("/api/order/checkout/webhook", express.raw({ type: "*/*" }));
app.use(express.json());

app.get("/health", (req: Request, res: Response) => {
  res.send({ message: "health OK!" });
});

app.use("/api/my/user", myUserRoute);
app.use("/api/my/restaurant", myRestaurantRoute);
app.use("/api/restaurant", restaurantRoute);
app.use("/api/order", orderRoute);

app.get("/api/history/:sessionId", async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    const history = await Chat.find({ sessionId }).sort({ timestamp: 1 });
    res.json(history);
  } catch (error) {
    console.error("Error fetching chat history:", error);
    res.status(500).json({ message: "Error fetching history" });
  }
});

// ===================================================================
//  REAL-TIME CHATBOT LOGIC (Socket.IO)
// ===================================================================
io.on("connection", (socket: Socket<ClientToServerEvents, ServerToClientEvents>) => {
  console.log(`✅ Chat user connected: ${socket.id}`);

  socket.on("sendMessage", async (data) => {
    try {
      const { message, sessionId } = data;
      console.log(`[${sessionId}] User message: ${message}`);

      const userChat = new Chat({ sender: 'user', message, sessionId });
      await userChat.save();

      const botResponse = await handleUserQuery(message);
      console.log(`[${sessionId}] Bot response: ${botResponse}`);

      const botChat = new Chat({ sender: 'bot', message: botResponse, sessionId });
      await botChat.save();

      socket.emit("receiveMessage", { sender: 'bot', message: botResponse });
    } catch (error) {
      console.error("Error handling message:", error);
      socket.emit("receiveMessage", {
        sender: 'bot',
        message: "Sorry, something went wrong on my end.",
      });
    }
  });

  socket.on("disconnect", () => {
    console.log(`❌ Chat user disconnected: ${socket.id}`);
  });
});

// ===================================================================
//  CHATBOT AI & HELPER FUNCTIONS
// ===================================================================
interface IIntentClassification {
  intent: string;
  entities: { [key: string]: any };
}

async function getIntentAndEntities(message: string): Promise<IIntentClassification> {
  const prompt = `
        You are an expert intent classifier for a chatbot that helps users find information about restaurants from a database.
        Your job is to analyze the user's message and determine their intent and extract relevant entities.
        You must respond in a valid JSON format. Do not add any text before or after the JSON object.
        --- AVAILABLE INTENTS & ENTITIES ---
        1. "find_restaurants": Finds restaurants.
           - entities: "city" (string), "cuisine" (string)
        2. "get_restaurant_details": Gets specific details about one restaurant.
           - entities: "restaurantName" (string), "city" (string, optional), "detail" (string, e.g., "deliveryPrice", "deliveryTime", "cuisines")
        3. "get_menu": Gets the full menu for a restaurant.
           - entities: "restaurantName" (string), "city" (string, optional)
        4. "get_item_price": Gets the price of a specific menu item.
           - entities: "restaurantName" (string), "menuItemName" (string), "city" (string, optional)
        5. "general_knowledge": For any question not related to restaurants.
           - entities: {}
        --- EXAMPLES ---
        User: "find chinese food in Karachi" -> {"intent": "find_restaurants", "entities": {"city": "Karachi", "cuisine": "Chinese"}}
        User: "delivery price for The Monal in Lahore?" -> {"intent": "get_restaurant_details", "entities": {"restaurantName": "The Monal", "city": "Lahore", "detail": "deliveryPrice"}}
        User: "menu for Savoy Grill" -> {"intent": "get_menu", "entities": {"restaurantName": "Savoy Grill"}}
        User: "how much is beef burger at bundu khan" -> {"intent": "get_item_price", "entities": {"restaurantName": "Bundu Khan", "menuItemName": "Beef Burger"}}
        User: "what is the capital of France" -> {"intent": "general_knowledge", "entities": {}}
        --- END OF EXAMPLES ---
        User Message: "${message}"
        Your JSON Response:
    `;
  try {
    const result = await model.generateContent(prompt);
    const text = result.response.text();
    const jsonText = text.replace(/```json/g, '').replace(/```/g, '').trim();
    return JSON.parse(jsonText);
  } catch (error) {
    console.error("Error parsing AI response:", error);
    return { intent: "general_knowledge", entities: {} };
  }
}

async function handleUserQuery(message: string): Promise<string> {
  const classification = await getIntentAndEntities(message);
  console.log("AI Classification:", classification);

  const { intent, entities } = classification;
  const createSearchRegex = (term: string) => new RegExp(term, "i");

  switch (intent) {
    case "find_restaurants":
      if (!entities.city) return "I can search for restaurants, but which city are you in?";
      const query: any = { city: createSearchRegex(entities.city) };
      if (entities.cuisine) {
        query.cuisines = createSearchRegex(entities.cuisine);
      }
      const results = await Restaurant.find(query);
      if (results.length === 0) return "❌ No restaurants found matching your criteria.";
      if (results.length === 1) return `I found one: ${results[0].restaurantName}. Would you like to see the menu?`;
      const names = results.map(r => r.restaurantName).join(", ");
      return `I found a few: ${names}. Which one are you interested in?`;

    case "get_restaurant_details":
      if (!entities.restaurantName) return "Which restaurant are you asking about?";
      const restaurant = await Restaurant.findOne({ restaurantName: createSearchRegex(entities.restaurantName) });
      if (!restaurant) return `Sorry, I couldn't find a restaurant named "${entities.restaurantName}".`;
      return formatRestaurantDetails(restaurant, entities.detail);

    case "get_menu":
      if (!entities.restaurantName) return "Which restaurant's menu would you like to see?";
      const menuRestaurant = await Restaurant.findOne({ restaurantName: createSearchRegex(entities.restaurantName) });
      if (!menuRestaurant) return `Sorry, couldn't find a restaurant named "${entities.restaurantName}".`;
      return formatMenu(menuRestaurant);

    case "get_item_price":
      if (!entities.restaurantName || !entities.menuItemName) return "Please tell me both the restaurant and the item name.";
      const priceRestaurant = await Restaurant.findOne({ restaurantName: createSearchRegex(entities.restaurantName) });
      if (!priceRestaurant) return `Sorry, couldn't find a restaurant named "${entities.restaurantName}".`;
      return findAndFormatItemPrice(priceRestaurant, entities.menuItemName);

    case "general_knowledge":
    default:
      console.log("Falling back to general knowledge for:", message);
      const result = await model.generateContent(message);
      return result.response.text();
  }
}

function formatRestaurantDetails(restaurant: any, detail?: string): string {
  switch (detail) {
    case "deliveryPrice":
      return `🚚 The delivery price for ${restaurant.restaurantName} is Rs. ${restaurant.deliveryPrice}.`;
    case "deliveryTime":
      return `⏱️ Estimated delivery for ${restaurant.restaurantName} is ${restaurant.estimatedDeliveryTime} minutes.`;
    case "cuisines":
      return `🥘 ${restaurant.restaurantName} serves: ${restaurant.cuisines.join(", ")}.`;
    default:
      return `📝 For ${restaurant.restaurantName}: delivery is Rs. ${restaurant.deliveryPrice}, takes about ${restaurant.estimatedDeliveryTime} minutes, and they serve ${restaurant.cuisines.join(", ")}.`;
  }
}

function formatMenu(restaurant: any): string {
  if (!restaurant.menuItems || restaurant.menuItems.length === 0) {
    return `Sorry, I don't have the menu for ${restaurant.restaurantName}.`;
  }
  const menuString = restaurant.menuItems.map((item:any) => `${item.name} - Rs. ${item.price}`).join("\n");
  return `📜 Menu for ${restaurant.restaurantName}:\n${menuString}`;
}

function findAndFormatItemPrice(restaurant: any, itemName: string): string {
  const item = restaurant.menuItems.find((i:any) => i.name.toLowerCase().includes(itemName.toLowerCase()));
  if (item) {
    return `💸 At ${restaurant.restaurantName}, a ${item.name} costs Rs. ${item.price}.`;
  }
  return `🤔 I couldn't find an item called "${itemName}" on the menu for ${restaurant.restaurantName}.`;
}

// ===================================================================
//  START SERVER
// ===================================================================
const PORT = process.env.PORT || 7000;
server.listen(PORT, () => {
  console.log(`🚀 Unified server running on http://localhost:${PORT}`);
});