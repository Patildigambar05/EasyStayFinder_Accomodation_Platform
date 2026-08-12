(function () {
    const rootElement = document.getElementById('listing-ai-chat');
    if (!rootElement || !window.React || !window.ReactDOM) return;

    const { createElement: h, useEffect, useRef, useState } = React;
    const listingId = rootElement.dataset.listingId;
    const hostEmail = rootElement.dataset.hostEmail;

    function ListingChat() {
        const [isOpen, setIsOpen] = useState(false);
        const [question, setQuestion] = useState('');
        const [messages, setMessages] = useState([]);
        const [isTyping, setIsTyping] = useState(false);
        const messageEndRef = useRef(null);

        useEffect(() => {
            if (isOpen) messageEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, [messages, isTyping, isOpen]);

        async function sendQuestion(event) {
            event.preventDefault();
            const trimmedQuestion = question.trim();
            if (!trimmedQuestion || isTyping) return;

            setMessages(current => [...current, { role: 'user', text: trimmedQuestion }]);
            setQuestion('');
            setIsTyping(true);

            try {
                const response = await fetch(`/api/listings/${listingId}/ask`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ question: trimmedQuestion })
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || 'I could not answer that right now.');
                setMessages(current => [...current, { role: 'assistant', text: result.answer, contactHost: Boolean(result.fallback) }]);
            } catch (error) {
                setMessages(current => [...current, { role: 'assistant', text: 'AI is unavailable right now. Please message the host directly.', contactHost: true }]);
            } finally {
                setIsTyping(false);
            }
        }

        return h(React.Fragment, null,
            isOpen && h('section', { className: 'listing-chat-panel', role: 'dialog', 'aria-label': 'Ask about this listing' },
                h('header', { className: 'listing-chat-header' },
                    h('h2', null, 'Ask about this stay'),
                    h('button', { className: 'listing-chat-close', type: 'button', onClick: () => setIsOpen(false), 'aria-label': 'Close chat' }, '×')
                ),
                h('div', { className: 'listing-chat-messages', 'aria-live': 'polite' },
                    messages.length === 0 && h('p', { className: 'listing-chat-empty' }, 'Ask about amenities, location, price, or house rules.'),
                    messages.map((message, index) => h('div', { className: `listing-chat-message ${message.role}`, key: index },
                        message.text,
                        message.contactHost && hostEmail && h('a', { className: 'listing-chat-host-cta', href: `mailto:${encodeURIComponent(hostEmail)}?subject=${encodeURIComponent('Question about this listing')}` }, 'Message host directly')
                    )),
                    isTyping && h('div', { className: 'listing-chat-typing' }, 'AI is typing…'),
                    h('div', { ref: messageEndRef })
                ),
                h('form', { className: 'listing-chat-form', onSubmit: sendQuestion },
                    h('input', { value: question, onChange: event => setQuestion(event.target.value), placeholder: 'Ask a question…', 'aria-label': 'Question about this listing', disabled: isTyping }),
                    h('button', { type: 'submit', disabled: isTyping || !question.trim(), 'aria-label': 'Send question' }, h('i', { className: 'fa-solid fa-paper-plane' }))
                )
            ),
            h('button', { className: 'listing-chat-bubble', type: 'button', onClick: () => setIsOpen(open => !open), 'aria-label': isOpen ? 'Close listing chat' : 'Ask about this listing', 'aria-expanded': isOpen },
                h('i', { className: isOpen ? 'fa-solid fa-xmark' : 'fa-solid fa-message' })
            )
        );
    }

    ReactDOM.createRoot(rootElement).render(h(ListingChat));
})();
