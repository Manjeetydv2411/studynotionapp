const path = require("path");
require("dotenv").config({
    path: path.resolve(__dirname, "../.env")
});


const express = require("express");
const app = express();

const userRoutes = require("./routes/User");
const profileRoutes = require("./routes/Profile");
const paymentRoutes = require("./routes/Payment");
const categoryRoutes = require("./routes/Category");
const courseRoutes = require("./routes/Course");
const contactUsRoute = require("./routes/Contact");
const quizRoutes = require("./routes/quizRoutes");
const database = require("./config/database");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const {cloudinaryConnect } = require("./config/cloudinary");
const fileUpload = require("express-fileupload");
// const dotenv = require("dotenv");

// dotenv.config();
const PORT = process.env.PORT || 4000;

//database connect
database.connect();
//middlewares
app.use(express.json());
app.use(cookieParser());


//frontend ke req ko entertain kr payenge 
 
app.use(
	cors({
		origin: [
			"http://localhost:3000",
			process.env.FRONTEND_URL,
		].filter(Boolean),
		credentials: true,
	})
)

app.use(
	fileUpload({
		useTempFiles:true,
		tempFileDir:"/tmp",
	})
)
//cloudinary connection
cloudinaryConnect();

//routes mount
app.use("/api/v1/auth", userRoutes);
app.use("/api/v1/profile", profileRoutes);
app.use("/api/v1/course", courseRoutes);

app.use("/api/v1/category", categoryRoutes);
app.use("/api/v1/payment", paymentRoutes);
app.use("/api/v1/reach", contactUsRoute);
app.use("/api/v1/quiz", quizRoutes);

//default route

app.get("/", (req, res) => {
	return res.json({
		success:true,
		message:'Your server is up and running....'
	});
});

//activate the server

app.listen(PORT, () => {
	console.log(`App is running at ${PORT}`)
})

