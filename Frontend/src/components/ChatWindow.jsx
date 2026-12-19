import { memo, useEffect, useRef } from 'react'
import { CheckCircle2, XCircle, Clock } from 'lucide-react'
import './ChatWindow.css'

const StepBadges = ({ steps }) => {
  if (!Array.isArray(steps) || steps.length === 0) return null
  return (
    <div className="agent-steps">
      {steps.map((step, i) => {
        const argLabel = step.arguments?.app || step.arguments?.expression || ''
        const Icon =
          step.status === 'success'
            ? CheckCircle2
            : step.status === 'running'
              ? Clock
              : XCircle
        return (
          <span
            key={step.id ?? `${step.name}-${i}`}
            className={`agent-step agent-step--${step.status || 'success'}`}
            title={step.error || `${step.name} (${step.durationMs ?? 0}ms)`}
          >
            <Icon size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>
              {step.name}
              {argLabel ? `(${argLabel})` : ''}
            </span>
          </span>
        )
      })}
    </div>
  )
}

const ChatWindow = memo(function ChatWindow({
  messages = [],
  isLoading = false,
  isFetchingHistory = false,
  onConfirmCommand,
}) {
  const containerRef = useRef(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [messages.length, isLoading])

  return (
    <main ref={containerRef} className="chat-window">
      {isFetchingHistory && messages.length === 0 ? (
        <div className="chat-empty">
          <p className="message-bubble loading">Loading conversation...</p>
        </div>
      ) : messages.length === 0 ? (
        <div className="chat-empty">
          <h1>How can I help you today?</h1>
        </div>
      ) : (
        <div className="chat-messages">
          {messages.map((msg, index) => (
            <div
              key={msg.id ?? msg._id ?? index}
              className={`message-row ${
                msg.role === 'user' ? 'user' : 'assistant'
              }`}
            >
              <div className="message-content">
                {msg.role === 'assistant' ? (
                  <StepBadges steps={msg.steps} />
                ) : null}
                <div className="message-bubble">{msg.content}</div>
                {msg.role === 'assistant' &&
                msg.needsConfirmation &&
                msg.originalCommand &&
                onConfirmCommand ? (
                  <button
                    type="button"
                    className="confirm-action-btn"
                    disabled={isLoading}
                    onClick={() => onConfirmCommand(msg.originalCommand)}
                  >
                    Approve &amp; Execute
                  </button>
                ) : null}
              </div>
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
