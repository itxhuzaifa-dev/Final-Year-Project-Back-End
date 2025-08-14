import express, { Request, Response } from "express";
import cors from "cors";
import "dotenv/config";
import mongoose from "mongoose";
import { v2 as cloudinary } from "cloudinary";
import myUserRoute from "./routes/MyUserRoute";
import myRestaurantRoute from "./routes/MyRestaurantRoute";
import restaurantRoute from "./routes/RestaurantRoute";
import orderRoute from "./routes/OrderRoute";

mongoose
    .connect(process.env.MONGODB_CONNECTION_STRING as string ||"mongodb+srv://huzaifa:FxoSfAVqRRWNwdaw@cluster0.t5ohj2x.mongodb.net/")
    .then(() => console.log("Connected to database!"));

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME ||"dgimdec4z", 
    api_key: process.env.CLOUDINARY_API_KEY || "845618248517186" ,
    api_secret: process.env.CLOUDINARY_API_SECRET  || "28Z1iPy89PJGQ6-l95dj2RRulSw"
});

// --------------
// --------------
const app = express();

app.use(cors());

app.use("/api/order/checkout/webhook", express.raw({ type: "*/*" }));

app.use(express.json());

app.get("/health", async (req: Request, res: Response) => {
    res.send({ message: "health OK!" });
});

app.use("/api/my/user", myUserRoute);
app.use("/api/my/restaurant", myRestaurantRoute);
app.use("/api/restaurant", restaurantRoute);
app.use("/api/order", orderRoute);



app.listen(7000, () => {
    console.log("server started on localhost:7000");
});
