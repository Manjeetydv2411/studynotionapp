import { useSelector } from "react-redux"
import { Navigate } from "react-router-dom"
import { ACCOUNT_TYPE } from "../../../utils/constants"

export default function StudentRoute({ children }) {
  const { token } = useSelector((state) => state.auth)
  const { user } = useSelector((state) => state.profile)

  if (!token) return <Navigate to="/login" replace />
  if (user?.accountType !== ACCOUNT_TYPE.STUDENT) {
    return <Navigate to="/dashboard/my-profile" replace />
  }
  return children
}
