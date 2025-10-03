import { useState, useEffect, useRef } from 'react'
import { io, Socket } from 'socket.io-client'
import './App.css'

interface Message {
  id: string
  text: string
  username: string
  ts: number
  type?: 'text' | 'voice' | 'file'
  audioData?: string
  fileName?: string
  fileSize?: number
}

interface User {
  username: string
  email: string
  registeredAt: number
}

interface AuthUser {
  username: string
  email: string
}

interface Room {
  id: string
  name: string
  description: string
  createdBy: string
  createdAt: number
  members: string[]
}

function App() {
  const [socket, setSocket] = useState<Socket | null>(null)
  const [connected, setConnected] = useState(false)
  const [authenticated, setAuthenticated] = useState(false)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [room, setRoom] = useState('')
  const [currentRoom, setCurrentRoom] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [messageText, setMessageText] = useState('')
  const [systemMessages, setSystemMessages] = useState<string[]>([])
  const [showLogin, setShowLogin] = useState(true)
  const [authError, setAuthError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [showCreateRoomModal, setShowCreateRoomModal] = useState(false)
  const [newRoomName, setNewRoomName] = useState('')
  const [newRoomDescription, setNewRoomDescription] = useState('')
  const [inviteEmails, setInviteEmails] = useState('')
  const [userRooms, setUserRooms] = useState<Room[]>([])
  const [createRoomLoading, setCreateRoomLoading] = useState(false)
  const [inviteRoomId, setInviteRoomId] = useState<string | null>(null)
  const [isRecording, setIsRecording] = useState(false)
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null)
  const [recordingTime, setRecordingTime] = useState(0)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const recordingIntervalRef = useRef<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Auth form states
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, systemMessages])

  useEffect(() => {
    // Check for invite parameter in URL
    const urlParams = new URLSearchParams(window.location.search)
    const inviteParam = urlParams.get('invite')
    if (inviteParam) {
      setInviteRoomId(inviteParam)
      // Clear the URL parameter
      window.history.replaceState({}, document.title, window.location.pathname)
    }
  }, [])

  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001'

  const handleRegister = async () => {
    if (!username.trim() || !email.trim() || !password.trim()) {
      setAuthError('All fields are required')
      return
    }

    setAuthLoading(true)
    setAuthError('')

    try {
      const response = await fetch(`${API_URL}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), email: email.trim(), password })
      })

      const data = await response.json()

      if (response.ok) {
        setCurrentUser(data.user)
        setAuthenticated(true)
        connectToServer(data.user)
        
        // If there's an invite, join the room after registration
        if (inviteRoomId) {
          await joinViaInvite(inviteRoomId, data.user.email)
          setInviteRoomId(null)
        }
      } else {
        setAuthError(data.error || 'Registration failed')
      }
    } catch (error) {
      setAuthError('Network error. Please try again.')
    } finally {
      setAuthLoading(false)
    }
  }

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      setAuthError('Email and password are required')
      return
    }

    setAuthLoading(true)
    setAuthError('')

    try {
      const response = await fetch(`${API_URL}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password })
      })

      const data = await response.json()

      if (response.ok) {
        setCurrentUser(data.user)
        setAuthenticated(true)
        connectToServer(data.user)
        
        // If there's an invite, join the room after login
        if (inviteRoomId) {
          await joinViaInvite(inviteRoomId, data.user.email)
          setInviteRoomId(null)
        }
      } else {
        setAuthError(data.error || 'Login failed')
      }
    } catch (error) {
      setAuthError('Network error. Please try again.')
    } finally {
      setAuthLoading(false)
    }
  }

  const loadUserRooms = async (userEmail: string) => {
    try {
      const response = await fetch(`${API_URL}/user-rooms/${userEmail}`)
      const data = await response.json()
      if (response.ok) {
        setUserRooms(data.rooms)
      }
    } catch (error) {
      console.error('Failed to load user rooms:', error)
    }
  }

  const createRoom = async () => {
    if (!newRoomName.trim() || !currentUser) return

    setCreateRoomLoading(true)
    try {
      const response = await fetch(`${API_URL}/create-room`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newRoomName.trim(),
          description: newRoomDescription.trim(),
          createdBy: currentUser.email,
          inviteEmails: inviteEmails.trim()
        })
      })

      const data = await response.json()
      if (response.ok) {
        setShowCreateRoomModal(false)
        setNewRoomName('')
        setNewRoomDescription('')
        setInviteEmails('')
        await loadUserRooms(currentUser.email)
        
        if (data.invitesSent > 0) {
          setAuthError(`Room created! Invitations sent to ${data.invitesSent} people.`)
          setTimeout(() => setAuthError(''), 3000)
        }
      } else {
        setAuthError(data.error || 'Failed to create room')
      }
    } catch (error) {
      setAuthError('Network error. Please try again.')
    } finally {
      setCreateRoomLoading(false)
    }
  }

  const joinViaInvite = async (roomId: string, userEmail: string) => {
    try {
      const response = await fetch(`${API_URL}/join-via-invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId, userEmail })
      })

      const data = await response.json()
      if (response.ok) {
        await loadUserRooms(userEmail)
        setAuthError(`Successfully joined "${data.room.name}"!`)
        setTimeout(() => setAuthError(''), 3000)
      } else {
        setAuthError(data.error || 'Failed to join room')
      }
    } catch (error) {
      setAuthError('Network error. Please try again.')
    }
  }

  const connectToServer = (_user: AuthUser) => {
    const newSocket = io(API_URL)
    setSocket(newSocket)

    newSocket.on('connect', () => {
      setConnected(true)
      loadUserRooms(_user.email)
    })

    newSocket.on('disconnect', () => {
      setConnected(false)
      setCurrentRoom('')
      setMessages([])
      setUsers([])
      setSystemMessages([])
    })

    newSocket.on('error', (error: string) => {
      setAuthError(error)
      setAuthenticated(false)
      setCurrentUser(null)
    })

    newSocket.on('message', (message: Message) => {
      setMessages(prev => [...prev, message])
    })

    newSocket.on('previousMessages', (messages: Message[]) => {
      setMessages(messages)
    })

    newSocket.on('system', (message: string) => {
      setSystemMessages(prev => [...prev, message])
    })

    newSocket.on('presence', (userList: User[]) => {
      setUsers(userList)
    })

    return () => {
      newSocket.close()
    }
  }

  const joinRoom = (roomId?: string) => {
    if (!socket || !currentUser) return
    
    const targetRoom = roomId || room.trim()
    if (!targetRoom) return

    if (currentRoom) {
      socket.emit('leave', { room: currentRoom, email: currentUser.email })
    }

    setCurrentRoom(targetRoom)
    setRoom('')
    
    // Clear messages and system messages for the new room
    setMessages([])
    setSystemMessages([])
    
    // Join the room - backend will send previous messages
    socket.emit('join', { room: targetRoom, email: currentUser.email })
  }

  const leaveRoom = () => {
    if (!socket || !currentRoom || !currentUser) return

    socket.emit('leave', { room: currentRoom, email: currentUser.email })
    setCurrentRoom('')
    setMessages([])
    setUsers([])
    setSystemMessages([])
  }

  const handleLogout = () => {
    // Disconnect socket if connected
    if (socket) {
      socket.disconnect()
      setSocket(null)
    }
    
    // Clear all state
    setAuthenticated(false)
    setCurrentUser(null)
    setConnected(false)
    setCurrentRoom('')
    setMessages([])
    setUsers([])
    setSystemMessages([])
    setRoom('')
    setMessageText('')
    setAuthError('')
    
    // Clear form fields
    setEmail('')
    setPassword('')
    setUsername('')
    setShowLogin(true)
  }

  const sendMessage = () => {
    if (!socket || !messageText.trim() || !currentRoom || !currentUser) return

    socket.emit('message', {
      room: currentRoom,
      text: messageText.trim(),
      username: currentUser.username,
      type: 'text'
    })
    setMessageText('')
  }

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      const audioChunks: Blob[] = []

      recorder.ondataavailable = (event) => {
        audioChunks.push(event.data)
      }

      recorder.onstop = () => {
        const audioBlob = new Blob(audioChunks, { type: 'audio/wav' })
        const reader = new FileReader()
        reader.onloadend = () => {
          const base64Audio = reader.result as string
          sendVoiceMessage(base64Audio)
        }
        reader.readAsDataURL(audioBlob)
        
        // Stop all tracks to release microphone
        stream.getTracks().forEach(track => track.stop())
      }

      setMediaRecorder(recorder)
      recorder.start()
      setIsRecording(true)
      setRecordingTime(0)

      // Start recording timer
      recordingIntervalRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1)
      }, 1000)

    } catch (error) {
      console.error('Error accessing microphone:', error)
      setAuthError('Could not access microphone. Please check permissions.')
    }
  }

  const stopRecording = () => {
    if (mediaRecorder && isRecording) {
      mediaRecorder.stop()
      setIsRecording(false)
      setRecordingTime(0)
      
      if (recordingIntervalRef.current) {
        clearInterval(recordingIntervalRef.current)
        recordingIntervalRef.current = null
      }
    }
  }

  const sendVoiceMessage = (audioData: string) => {
    if (!socket || !currentRoom || !currentUser) return

    socket.emit('message', {
      room: currentRoom,
      text: `🎤 Voice message (${recordingTime}s)`,
      username: currentUser.username,
      type: 'voice',
      audioData
    })
  }

  const handleFileSelect = () => {
    fileInputRef.current?.click()
  }

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    // Check file size (limit to 10MB)
    const maxSize = 10 * 1024 * 1024 // 10MB
    if (file.size > maxSize) {
      setAuthError('File size must be less than 10MB')
      return
    }

    const reader = new FileReader()
    reader.onloadend = () => {
      const base64File = reader.result as string
      sendFileMessage(file, base64File)
    }
    reader.readAsDataURL(file)

    // Clear the input
    event.target.value = ''
  }

  const sendFileMessage = (file: File, fileData: string) => {
    if (!socket || !currentRoom || !currentUser) return

    const isImage = file.type.startsWith('image/')
    const emoji = isImage ? '🖼️' : '📎'
    
    socket.emit('message', {
      room: currentRoom,
      text: `${emoji} ${file.name} (${formatFileSize(file.size)})`,
      username: currentUser.username,
      type: 'file',
      audioData: fileData, // Reusing audioData field for file data
      fileName: file.name,
      fileSize: file.size
    })
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString([], { 
      hour: '2-digit', 
      minute: '2-digit' 
    })
  }

  if (!authenticated) {
    return (
      <div className="app">
        <div className="login-container">
          <div className="login-card">
            <h1>💬 Chat App</h1>
            {inviteRoomId && (
              <div className="invite-notification">
                🎉 You've been invited to join a chat room! Please login or register to continue.
              </div>
            )}
            
            <div className="auth-tabs">
              <button 
                className={`tab-btn ${!showLogin ? 'active' : ''}`}
                onClick={() => {setShowLogin(false); setAuthError('')}}
              >
                Register
              </button>
              <button 
                className={`tab-btn ${showLogin ? 'active' : ''}`}
                onClick={() => {setShowLogin(true); setAuthError('')}}
              >
                Login
              </button>
            </div>
            
            {authError && (
              <div className="error-message">
                {authError}
              </div>
            )}

            <div className="auth-form">
              {!showLogin && (
                <input
                  type="text"
                  placeholder="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="auth-input"
                  disabled={authLoading}
                />
              )}
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="auth-input"
                disabled={authLoading}
              />
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && (showLogin ? handleLogin() : handleRegister())}
                className="auth-input"
                disabled={authLoading}
              />
              <button 
                onClick={showLogin ? handleLogin : handleRegister}
                disabled={authLoading || (!showLogin && !username.trim()) || !email.trim() || !password.trim()}
                className="auth-btn"
              >
                {authLoading ? 'Please wait...' : (showLogin ? 'Login' : 'Register')}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!connected) {
    return (
      <div className="app">
        <div className="login-container">
          <div className="login-card">
            <h1>💬 Connecting...</h1>
            <p>Please wait while we connect you to the chat server.</p>
          </div>
        </div>
      </div>
    )
  }

  if (!currentRoom) {
    return (
      <div className="app">
        <div className="room-container">
          <div className="room-card">
            <div className="room-header">
              <div>
                <h2>Welcome, {currentUser?.username}! 👋</h2>
                <p className="user-email">{currentUser?.email}</p>
              </div>
              <button onClick={handleLogout} className="logout-btn">
                Logout
              </button>
            </div>

            {authError && (
              <div className="error-message">
                {authError}
              </div>
            )}

            <div className="rooms-section">
              <div className="section-header">
                <h3>Your Rooms</h3>
                <button 
                  onClick={() => setShowCreateRoomModal(true)}
                  className="create-room-btn"
                >
                  Create Room
                </button>
              </div>

              {userRooms.length > 0 ? (
                <div className="rooms-list">
                  {userRooms.map((room) => (
                    <div key={room.id} className="room-item">
                      <div className="room-info">
                        <h4>{room.name}</h4>
                        {room.description && <p className="room-description">{room.description}</p>}
                        <span className="room-members">{room.members.length} members</span>
                      </div>
                      <button 
                        onClick={() => joinRoom(room.id)}
                        className="join-room-btn"
                      >
                        Join
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="no-rooms">
                  <p>You haven't joined any rooms yet.</p>
                  <p>Create a room or ask someone to invite you!</p>
                </div>
              )}

              <div className="manual-join">
                <h4>Join by Room ID</h4>
                <div className="form-group">
                  <input
                    type="text"
                    placeholder="Enter room ID"
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && joinRoom()}
                    className="room-input"
                  />
                  <button 
                    onClick={() => joinRoom()}
                    disabled={!room.trim()}
                    className="join-btn"
                  >
                    Join Room
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Create Room Modal */}
        {showCreateRoomModal && (
          <div className="modal-overlay">
            <div className="modal">
              <div className="modal-header">
                <h3>Create New Room</h3>
                <button 
                  onClick={() => setShowCreateRoomModal(false)}
                  className="close-btn"
                >
                  ×
                </button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label>Room Name *</label>
                  <input
                    type="text"
                    placeholder="Enter room name"
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                    className="modal-input"
                  />
                </div>
                <div className="form-group">
                  <label>Description</label>
                  <textarea
                    placeholder="Enter room description (optional)"
                    value={newRoomDescription}
                    onChange={(e) => setNewRoomDescription(e.target.value)}
                    className="modal-textarea"
                    rows={3}
                  />
                </div>
                <div className="form-group">
                  <label>Invite People (Email addresses)</label>
                  <textarea
                    placeholder="Enter email addresses separated by commas"
                    value={inviteEmails}
                    onChange={(e) => setInviteEmails(e.target.value)}
                    className="modal-textarea"
                    rows={2}
                  />
                  <small>People will be added to the room and can join immediately</small>
                </div>
              </div>
              <div className="modal-footer">
                <button 
                  onClick={() => setShowCreateRoomModal(false)}
                  className="cancel-btn"
                >
                  Cancel
                </button>
                <button 
                  onClick={createRoom}
                  disabled={!newRoomName.trim() || createRoomLoading}
                  className="create-btn"
                >
                  {createRoomLoading ? 'Creating...' : 'Create Room'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="app">
      <div className="chat-container">
        <div className="chat-header">
          <div className="room-info">
            <h2>#{userRooms.find(r => r.id === currentRoom)?.name || currentRoom}</h2>
            <span className="user-count">{users.length} user{users.length !== 1 ? 's' : ''}</span>
          </div>
          <div className="header-buttons">
            <button onClick={leaveRoom} className="leave-btn">
              Leave Room
            </button>
            <button onClick={handleLogout} className="logout-btn">
              Logout
            </button>
          </div>
        </div>

        <div className="chat-body">
          <div className="messages-container">
            <div className="messages">
              {systemMessages.map((msg, index) => (
                <div key={`system-${index}`} className="system-message">
                  <span className="system-text">{msg}</span>
                </div>
              ))}
              {messages.map((message) => (
                <div 
                  key={message.id} 
                  className={`message ${message.username === currentUser?.username ? 'own-message' : ''}`}
                >
                  <div className="message-header">
                    <span className="message-username">{message.username}</span>
                    <span className="message-time">{formatTime(message.ts)}</span>
                  </div>
                  <div className="message-text">
                    {message.type === 'voice' && message.audioData ? (
                      <div className="voice-message">
                        <span className="voice-text">{message.text}</span>
                        <audio controls className="voice-player">
                          <source src={message.audioData} type="audio/wav" />
                          Your browser does not support the audio element.
                        </audio>
                      </div>
                    ) : message.type === 'file' && message.audioData ? (
                      <div className="file-message">
                        <span className="file-text">{message.text}</span>
                        {message.fileName?.match(/\.(jpg|jpeg|png|gif|webp)$/i) ? (
                          <div className="image-preview">
                            <img 
                              src={message.audioData} 
                              alt={message.fileName}
                              className="shared-image"
                              onClick={() => window.open(message.audioData, '_blank')}
                            />
                          </div>
                        ) : (
                          <div className="file-download">
                            <a 
                              href={message.audioData} 
                              download={message.fileName}
                              className="download-link"
                            >
                              📥 Download {message.fileName}
                            </a>
                          </div>
                        )}
                      </div>
                    ) : (
                      message.text
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          </div>

          <div className="users-sidebar">
            <h3>Online Users</h3>
            <div className="users-list">
              {users.map((user, index) => (
                <div key={index} className="user-item">
                  <span className="user-status">🟢</span>
                  <span className="user-name">{user.username}</span>
                  {user.username === currentUser?.username && <span className="you-indicator">(you)</span>}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="message-input-container">
          {isRecording && (
            <div className="recording-indicator">
              <div className="recording-dot"></div>
              <span>Recording... {recordingTime}s</span>
              <button onClick={stopRecording} className="stop-recording-btn">
                Stop & Send
              </button>
            </div>
          )}
          <div className="message-input-wrapper">
            <textarea
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder={`Message #${userRooms.find(r => r.id === currentRoom)?.name || currentRoom}`}
              className="message-input"
              rows={1}
              disabled={isRecording}
            />
            <div className="input-controls">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                style={{ display: 'none' }}
                accept="image/*,.pdf,.doc,.docx,.txt,.zip,.rar"
              />
              <button 
                onClick={handleFileSelect}
                className="attachment-btn"
                title="Send file or image"
                disabled={isRecording}
              >
                📎
              </button>
              <button 
                onClick={isRecording ? stopRecording : startRecording}
                className={`voice-btn ${isRecording ? 'recording' : ''}`}
                title={isRecording ? 'Stop recording' : 'Record voice message'}
              >
                {isRecording ? '⏹️' : '🎤'}
              </button>
              <button 
                onClick={sendMessage}
                disabled={!messageText.trim() || isRecording}
                className="send-btn"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default App
