import { memo, useEffect, useRef } from 'react'
import './ChatWindow.css'

const ChatWindow = memo(function ChatWindow({ messages = [], isLoading = false }) {
  const containerRef = useRef(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [messages.length, isLoading])

  return (
    <main ref={containerRef} className="chat-window">
      {messages.length === 0 ? (
        <div className="chat-empty">
          <h1>How can I help you today?</h1>
        </div>
      ) : (
        <div className="chat-messages">
          {messages.map((msg, index) => (
            <div
              key={msg.id ?? index}
              className={`message-row ${
                msg.role === 'user' ? 'user' : 'assistant'
              }`}
            >
              <div className="message-bubble">{msg.content}</div>
            </div>
          ))}
          {isLoading && (
            <div className="message-row assistant">
              <div className="message-bubble loading">Thinking...</div>
            </div>
          )}
        </div>
      )}
    </main>
  )
})

export default ChatWindow
