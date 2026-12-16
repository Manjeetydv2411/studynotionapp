const BASE_URL = "http://localhost:4000/api/v1"

// AUTH ENDPOINTS
export const endpoints = {
  SENDOTP_API: BASE_URL + "/auth/sendotp",
  SIGNUP_API: BASE_URL + "/auth/signup",
  LOGIN_API: BASE_URL + "/auth/login",
  RESETPASSTOKEN_API: BASE_URL + "/auth/reset-password-token",
  RESETPASSWORD_API: BASE_URL + "/auth/reset-password",
}

// PROFILE ENDPOINTS
export const profileEndpoints = {
  GET_USER_DETAILS_API: BASE_URL + "/profile/getUserDetails",
  GET_USER_ENROLLED_COURSES_API: BASE_URL + "/profile/getEnrolledCourses",
  GET_INSTRUCTOR_DATA_API: BASE_URL + "/profile/instructorDashboard",
  GET_LEARNING_GOALS_API: BASE_URL + "/profile/learning-goals",
  UPDATE_LEARNING_GOALS_API: BASE_URL + "/profile/learning-goals",
}

// STUDENTS ENDPOINTS
export const studentEndpoints = {
  COURSE_PAYMENT_API: BASE_URL + "/payment/capturePayment",
  COURSE_VERIFY_API: BASE_URL + "/payment/verifyPayment",
  SEND_PAYMENT_SUCCESS_EMAIL_API: BASE_URL + "/payment/sendPaymentSuccessEmail",
}

// COURSE ENDPOINTS
export const courseEndpoints = {
  GET_ALL_COURSE_API: BASE_URL + "/course/getAllCourses",
  COURSE_DETAILS_API: BASE_URL + "/course/getCourseDetails",
  EDIT_COURSE_API: BASE_URL + "/course/editCourse",
  COURSE_CATEGORIES_API: BASE_URL + "/course/showAllCategories",
  CREATE_COURSE_API: BASE_URL + "/course/createCourse",
  CREATE_SECTION_API: BASE_URL + "/course/addSection",
  CREATE_SUBSECTION_API: BASE_URL + "/course/addSubSection",
  UPDATE_SECTION_API: BASE_URL + "/course/updateSection",
  UPDATE_SUBSECTION_API: BASE_URL + "/course/updateSubSection",
  GET_ALL_INSTRUCTOR_COURSES_API: BASE_URL + "/course/getInstructorCourses",
  DELETE_SECTION_API: BASE_URL + "/course/deleteSection",
  DELETE_SUBSECTION_API: BASE_URL + "/course/deleteSubSection",
  DELETE_COURSE_API: BASE_URL + "/course/deleteCourse",
  GET_FULL_COURSE_DETAILS_AUTHENTICATED:
    BASE_URL + "/course/getFullCourseDetails",
  LECTURE_COMPLETION_API: BASE_URL + "/course/updateCourseProgress",
  LEARNING_SESSION_START_API: BASE_URL + "/course/learning-session/start",
  LEARNING_SESSION_HEARTBEAT_API: BASE_URL + "/course/learning-session/heartbeat",
  LEARNING_SESSION_PAUSE_API: BASE_URL + "/course/learning-session/pause",
  LEARNING_SESSION_RESUME_API: BASE_URL + "/course/learning-session/resume",
  LEARNING_SESSION_END_API: BASE_URL + "/course/learning-session/end",
  LEARNING_SESSION_POSITION_API: BASE_URL + "/course/learning-session/position",
  LEARNING_SESSION_RESUME_INFO_API: BASE_URL + "/course/learning-session/resume",
  CREATE_RATING_API: BASE_URL + "/course/createRating",
}

// RATINGS AND REVIEWS
export const ratingsEndpoints = {
  REVIEWS_DETAILS_API: BASE_URL + "/course/getReviews",
}

// CATAGORIES API
export const categories = {
  CATEGORIES_API: BASE_URL + "/category/showAllCategories",
  CREATE_CATEGORY_API: BASE_URL + "/category/createCategory",
}

// CATALOG PAGE DATA
export const catalogData = {
  CATALOGPAGEDATA_API: BASE_URL + "/course/getCategoryPageDetails",
}
// CONTACT-US API
export const contactusEndpoint = {
  CONTACT_US_API: BASE_URL + "/reach/contact",
}

// SETTINGS PAGE API
export const settingsEndpoints = {
  UPDATE_DISPLAY_PICTURE_API: BASE_URL + "/profile/updateDisplayPicture",
  UPDATE_PROFILE_API: BASE_URL + "/profile/updateProfile",
  CHANGE_PASSWORD_API: BASE_URL + "/auth/changepassword",
  DELETE_PROFILE_API: BASE_URL + "/profile/deleteProfile",
}

// ANALYTICS ENDPOINTS
export const analyticsEndpoints = {
  GET_OVERVIEW_API: BASE_URL + "/profile/learning-analytics/overview",
  GET_ACTIVITY_API: BASE_URL + "/profile/learning-analytics/activity",
  GET_STREAKS_API: BASE_URL + "/profile/learning-analytics/streaks",
  GET_GOALS_API: BASE_URL + "/profile/learning-analytics/goals",
  UPDATE_GOALS_API: BASE_URL + "/profile/learning-goals",
  GET_COURSES_API: BASE_URL + "/profile/learning-analytics/courses",
  GET_CONTINUE_API: BASE_URL + "/profile/learning-analytics/continue",
  GET_RECENT_API: BASE_URL + "/profile/learning-analytics/recent",
}
