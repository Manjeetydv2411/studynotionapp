const mongoose=require("mongoose");

const profileSchema= new mongoose.Schema({
    gender:{
        type:String,
    },
    dateOfBirth:{
        type:String,
    },
    about:{
        type:String,
        trim:true,
    },
    contactNumber:{
        type:Number,
        trim:true,
    },
    learningGoals:{
        dailyGoalMinutes: {
            type: Number,
            default: 0,
            validate: {
                validator: (v) => v >= 0,
                message: "Daily goal must be non-negative"
            }
        },
        weeklyGoalMinutes: {
            type: Number,
            default: 0,
            validate: {
                validator: (v) => v >= 0,
                message: "Weekly goal must be non-negative"
            }
        }
    }
})

module.exports=mongoose.model("Profile",profileSchema);
