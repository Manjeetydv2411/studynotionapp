import { useCallback, useEffect, useRef, useState } from "react"
import { useDispatch, useSelector } from "react-redux"
import { useNavigate, useParams } from "react-router-dom"

import "video-react/dist/video-react.css"
import { useLocation } from "react-router-dom"
import { BigPlayButton, Player } from "video-react"

import { markLectureAsComplete } from "../../../services/operations/courseDetailsAPI"
import { apiConnector } from "../../../services/apiconnector"
import { courseEndpoints } from "../../../services/apis"
import { updateCompletedLectures } from "../../../Slices/viewCourseSlice"
import IconBtn from "../../Common/IconBtn"

const VideoDetails = () => {
  const { courseId, sectionId, subSectionId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const playerRef = useRef(null)
  const dispatch = useDispatch()
  const { token } = useSelector((state) => state.auth)
  const { courseSectionData, courseEntireData, completedLectures } =
    useSelector((state) => state.viewCourse)

  const [videoData, setVideoData] = useState([])
  const [previewSource, setPreviewSource] = useState("")
  const [videoEnded, setVideoEnded] = useState(false)
  const [loading, setLoading] = useState(false)
  const visibilityRef = useRef(true)
  const playbackRef = useRef({ playing: false, buffering: false, seeking: false })
  const restoredPositionRef = useRef(false)
  const sessionRef = useRef({ id: null, sequence: 0, heartbeat: null, starting: false })

  const sessionApi = useCallback(async (method, url, body = {}) => {
    const response = await apiConnector(method, url, body, { Authorization: `Bearer ${token}` })
    return response.data
  }, [token])

  const getCurrentTime = useCallback(() => {
    const currentTime = playerRef.current?.getState?.()?.player?.currentTime
    return Number.isFinite(currentTime) && currentTime >= 0 ? Math.floor(currentTime) : null
  }, [])

  const stopHeartbeat = useCallback(() => {
    if (sessionRef.current.heartbeat) clearInterval(sessionRef.current.heartbeat)
    sessionRef.current.heartbeat = null
  }, [])

  const endLearningSession = useCallback(async () => {
    const session = sessionRef.current
    if (!session.id) return
    stopHeartbeat()
    try {
      const currentTime = getCurrentTime()
      await sessionApi("POST", courseEndpoints.LEARNING_SESSION_END_API, {
        sessionId: session.id,
        clientSequence: ++session.sequence,
        ...(currentTime !== null ? { playbackPositionSeconds: currentTime } : {}),
      })
    } catch (error) {
      console.warn("Unable to end learning session", error)
    }
    session.id = null
  }, [getCurrentTime, sessionApi, stopHeartbeat])

  const startLearningSession = useCallback(async () => {
    if (!token || !courseId || !subSectionId || sessionRef.current.starting) return
    if (sessionRef.current.id) {
      try {
        await sessionApi("POST", courseEndpoints.LEARNING_SESSION_RESUME_API, {
          sessionId: sessionRef.current.id,
          clientSequence: ++sessionRef.current.sequence,
          playbackPositionSeconds: getCurrentTime(),
        })
        stopHeartbeat()
        const heartbeat = async () => {
          if (!sessionRef.current.id) return
          const currentTime = Math.floor(playerRef.current?.getState?.()?.player?.currentTime || 0)
          await sessionApi("POST", courseEndpoints.LEARNING_SESSION_HEARTBEAT_API, {
            sessionId: sessionRef.current.id,
            clientSequence: ++sessionRef.current.sequence,
            playbackPositionSeconds: currentTime,
            isPlaying: visibilityRef.current && playbackRef.current.playing && !playbackRef.current.buffering && !playbackRef.current.seeking,
          })
        }
        sessionRef.current.heartbeat = setInterval(heartbeat, 20000)
      } catch (error) { console.warn("Unable to resume learning session", error) }
      return
    }
    try {
      const result = await sessionApi("POST", courseEndpoints.LEARNING_SESSION_START_API, {
        courseId,
        subsectionId: subSectionId,
        playbackPositionSeconds: getCurrentTime(),
      })
      sessionRef.current.id = result.data.sessionId
      sessionRef.current.sequence = 0
      const heartbeat = async () => {
        if (!sessionRef.current.id) return
        const currentTime = Math.floor(playerRef.current?.getState?.()?.player?.currentTime || 0)
        await sessionApi("POST", courseEndpoints.LEARNING_SESSION_HEARTBEAT_API, {
          sessionId: sessionRef.current.id,
          clientSequence: ++sessionRef.current.sequence,
          playbackPositionSeconds: currentTime,
          isPlaying: visibilityRef.current && playbackRef.current.playing && !playbackRef.current.buffering && !playbackRef.current.seeking,
        })
      }
      sessionRef.current.heartbeat = setInterval(heartbeat, 20000)
    } catch (error) {
      console.warn("Unable to start learning session", error)
    }
  }, [courseId, getCurrentTime, sessionApi, stopHeartbeat, subSectionId, token])

  useEffect(() => {
    const onVisibilityChange = () => { visibilityRef.current = document.visibilityState === "visible" }
    document.addEventListener("visibilitychange", onVisibilityChange)
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange)
      void endLearningSession()
    }
  }, [endLearningSession])

  useEffect(() => {
    restoredPositionRef.current = false
    void (async () => {
      if (!courseSectionData.length) return
      if (!courseId && !sectionId && !subSectionId) {
        navigate(`/dashboard/enrolled-courses`)
      } else {
        // console.log("courseSectionData", courseSectionData)
        const filteredData = courseSectionData.filter(
          (course) => course._id === sectionId
        )
        // console.log("filteredData", filteredData)
        const filteredVideoData = filteredData?.[0]?.subSection.filter(
          (data) => data._id === subSectionId
        )
        // console.log("filteredVideoData", filteredVideoData)
        setVideoData(filteredVideoData?.[0] || null)
        setPreviewSource(courseEntireData.thumbnail)
        setVideoEnded(false)
      }
    })()
  }, [courseId, courseEntireData, courseSectionData, location.pathname, navigate, sectionId, subSectionId])

  // check if the lecture is the first video of the course
  const isFirstVideo = () => {
    const currentSectionIndx = courseSectionData.findIndex(
      (data) => data._id === sectionId
    )

    const currentSubSectionIndx = courseSectionData[
      currentSectionIndx
    ].subSection.findIndex((data) => data._id === subSectionId)

    if (currentSectionIndx === 0 && currentSubSectionIndx === 0) {
      return true
    } else {
      return false
    }
  }

  // go to the next video
  const goToNextVideo = () => {
    // console.log(courseSectionData)

    const currentSectionIndx = courseSectionData.findIndex(
      (data) => data._id === sectionId
    )

    const noOfSubsections =
      courseSectionData[currentSectionIndx].subSection.length

    const currentSubSectionIndx = courseSectionData[
      currentSectionIndx
    ].subSection.findIndex((data) => data._id === subSectionId)

    // console.log("no of subsections", noOfSubsections)

    if (currentSubSectionIndx !== noOfSubsections - 1) {
      const nextSubSectionId =
        courseSectionData[currentSectionIndx].subSection[
          currentSubSectionIndx + 1
        ]._id
      navigate(
        `/view-course/${courseId}/section/${sectionId}/sub-section/${nextSubSectionId}`
      )
    } else {
      const nextSectionId = courseSectionData[currentSectionIndx + 1]._id
      const nextSubSectionId =
        courseSectionData[currentSectionIndx + 1].subSection[0]._id
      navigate(
        `/view-course/${courseId}/section/${nextSectionId}/sub-section/${nextSubSectionId}`
      )
    }
  }

  // check if the lecture is the last video of the course
  const isLastVideo = () => {
    const currentSectionIndx = courseSectionData.findIndex(
      (data) => data._id === sectionId
    )

    const noOfSubsections =
      courseSectionData[currentSectionIndx].subSection.length

    const currentSubSectionIndx = courseSectionData[
      currentSectionIndx
    ].subSection.findIndex((data) => data._id === subSectionId)

    if (
      currentSectionIndx === courseSectionData.length - 1 &&
      currentSubSectionIndx === noOfSubsections - 1
    ) {
      return true
    } else {
      return false
    }
  }

  // go to the previous video
  const goToPrevVideo = () => {
    // console.log(courseSectionData)

    const currentSectionIndx = courseSectionData.findIndex(
      (data) => data._id === sectionId
    )

    const currentSubSectionIndx = courseSectionData[
      currentSectionIndx
    ].subSection.findIndex((data) => data._id === subSectionId)

    if (currentSubSectionIndx !== 0) {
      const prevSubSectionId =
        courseSectionData[currentSectionIndx].subSection[
          currentSubSectionIndx - 1
        ]._id
      navigate(
        `/view-course/${courseId}/section/${sectionId}/sub-section/${prevSubSectionId}`
      )
    } else {
      const prevSectionId = courseSectionData[currentSectionIndx - 1]._id
      const prevSubSectionLength =
        courseSectionData[currentSectionIndx - 1].subSection.length
      const prevSubSectionId =
        courseSectionData[currentSectionIndx - 1].subSection[
          prevSubSectionLength - 1
        ]._id
      navigate(
        `/view-course/${courseId}/section/${prevSectionId}/sub-section/${prevSubSectionId}`
      )
    }
  }

  const handleLectureCompletion = async () => {
    setLoading(true)
    const res = await markLectureAsComplete(
      { courseId: courseId, subsectionId: subSectionId },
      token
    )
    if (res) {
      dispatch(updateCompletedLectures(subSectionId))
    }
    setLoading(false)
  }

  return (
    <div className="flex flex-col gap-5 text-white">
      {!videoData ? (
        <img
          src={previewSource}
          alt="Preview"
          className="h-full w-full rounded-md object-cover"
        />
      ) : (
        <Player
          ref={playerRef}
          aspectRatio="16:9"
          playsInline
          onPlay={() => {
            playbackRef.current.playing = true
            playbackRef.current.buffering = false
            playbackRef.current.seeking = false
            void startLearningSession()
          }}
          onCanPlay={() => { playbackRef.current.buffering = false }}
          onWaiting={() => { playbackRef.current.buffering = true }}
          onSeeking={() => { playbackRef.current.seeking = true }}
          onSeeked={() => { playbackRef.current.seeking = false }}
          onPause={async () => {
            playbackRef.current.playing = false
            const session = sessionRef.current
            if (!session.id) return
            clearInterval(session.heartbeat)
            session.heartbeat = null
            try {
              await sessionApi("POST", courseEndpoints.LEARNING_SESSION_PAUSE_API, {
                sessionId: session.id,
                clientSequence: ++session.sequence,
                playbackPositionSeconds: getCurrentTime(),
              })
            } catch (error) { console.warn("Unable to pause learning session", error) }
          }}
          onLoadedMetadata={async () => {
            if (restoredPositionRef.current || !token || !courseId) return
            try {
              const response = await sessionApi("GET", `${courseEndpoints.LEARNING_SESSION_RESUME_INFO_API}/${courseId}`)
              const resume = response?.data
              const duration = playerRef.current?.getState?.()?.player?.duration
              const saved = Number(resume?.lastPlaybackPositionSeconds)
              if (resume?.lastAccessedLecture === subSectionId && Number.isFinite(saved) && saved > 0 && (!Number.isFinite(duration) || saved < duration)) {
                playerRef.current?.seek(saved)
              }
            } catch (error) { console.warn("Unable to restore playback position", error) }
            restoredPositionRef.current = true
          }}
          onEnded={async () => { playbackRef.current.playing = false; await endLearningSession(); setVideoEnded(true) }}
          src={videoData?.videoUrl}
        >
          <BigPlayButton position="center" />
          {/* Render When Video Ends */}
          {videoEnded && (
            <div
              style={{
                backgroundImage:
                  "linear-gradient(to top, rgb(0, 0, 0), rgba(0,0,0,0.7), rgba(0,0,0,0.5), rgba(0,0,0,0.1)",
              }}
              className="full absolute inset-0 z-[100] grid h-full place-content-center font-inter"
            >
              {!completedLectures.includes(subSectionId) && (
                <IconBtn
                  disabled={loading}
                  onclick={() => handleLectureCompletion()}
                  text={!loading ? "Mark As Completed" : "Loading..."}
                  customClasses="text-xl max-w-max px-4 mx-auto"
                />
              )}
              <IconBtn
                disabled={loading}
                onclick={() => {
                  if (playerRef?.current) {
                    // set the current time of the video to 0
                    playerRef?.current?.seek(0)
                    setVideoEnded(false)
                  }
                }}
                text="Rewatch"
                customClasses="text-xl max-w-max px-4 mx-auto mt-2"
              />
              <div className="mt-10 flex min-w-[250px] justify-center gap-x-4 text-xl">
                {!isFirstVideo() && (
                  <button
                    disabled={loading}
                    onClick={goToPrevVideo}
                    className="blackButton"
                  >
                    Prev
                  </button>
                )}
                {!isLastVideo() && (
                  <button
                    disabled={loading}
                    onClick={goToNextVideo}
                    className="blackButton"
                  >
                    Next
                  </button>
                )}
              </div>
            </div>
          )}
        </Player>
      )}

      <h1 className="mt-4 text-3xl font-semibold">{videoData?.title || videoData?.tiltle}</h1>
      <p className="pt-2 pb-6">{videoData?.description}</p>
    </div>
  )
}

export default VideoDetails
// video