import { memo, useCallback } from 'react'
import { MessageSquare, Plus, Trash2 } from 'lucide-react'
import "./Sidebar.css";

const ThreadItem = memo(function ThreadItem({
  thread,
  isActive,
  onSelect,
  onDelete,
}) {
  const handleSelect = useCallback(
    () => onSelect(thread.threadId),
    [onSelect, thread.threadId]
  )
  const handleDelete = useCallback(
    () => onDelete(thread.threadId),
    [onDelete, thread.threadId]
  )

  return (
    <div className={`thread-item${isActive ? ' active' : ''}`}>
      <button
        type="button"
        className="thread-select-btn"
        onClick={handleSelect}
        aria-current={isActive ? 'page' : undefined}
      >
        <MessageSquare
          size={15}
          strokeWidth={1.8}
          className="thread-icon"
          aria-hidden="true"
        />
        <span className="thread-title">{thread.title || 'New Chat'}</span>
      </button>
      {onDelete && (
        <button
          type="button"
          className="delete-thread-btn"
          aria-label={`Delete ${thread.title || 'New Chat'}`}
          onClick={handleDelete}
        >
          <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      )}
    </div>
  )
})

const Sidebar = memo(function Sidebar({
  threads = [],
  activeThreadId,
  onSelectThread,
  onNewChat,
  onDeleteThread,
}) {
  return (
    <aside className='sidebar'>
      <button type='button' className='new-chat-btn' onClick={onNewChat}>
        <Plus size={16} strokeWidth={2} aria-hidden="true" />
        <span>New Chat</span>
      </button>

      <div className='thread-list'>
        {threads.length === 0 ? (
          <p className='empty-threads'>No chats yet</p>
        ) : (
          threads.map((thread) => (
            <ThreadItem
              key={thread.threadId}
              thread={thread}
              isActive={thread.threadId === activeThreadId}
              onSelect={onSelectThread}
              onDelete={onDeleteThread}
            />
          ))
        )}
      </div>
    </aside>
  );
})

export default Sidebar;
