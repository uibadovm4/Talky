export interface AuthUser {
  id: string
  email: string
  username: string
  avatarUrl: string | null
  bio: string
  createdAt: string
}

export interface ApiError extends Error {
  status?: number
}
