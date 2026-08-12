document.addEventListener('DOMContentLoaded', () => {
    if (!window.React || !window.ReactDOM) {
        console.warn('React or ReactDOM is not available, falling back to legacy search UI');
        return;
    }

    const listingsContainer = document.querySelector('#filters');
    const listingGrid = document.querySelector('.row.row-cols-lg-3.row-cols-md-2.row-cols-sm-1.mt-3');
    if (!listingGrid) return;

    const mount = document.createElement('section');
    mount.className = 'react-vibe-search-root';
    mount.id = 'react-vibe-search-root';
    mount.setAttribute('aria-live', 'polite');

    const filterHost = document.createElement('div');
    filterHost.className = 'vibe-search-filter-host';

    listingGrid.insertBefore(mount, listingGrid.firstChild);

    const VibeSearch = () => {
        const [query, setQuery] = React.useState('');
        const [loading, setLoading] = React.useState(false);
        const [results, setResults] = React.useState([]);
        const [filtersVisible, setFiltersVisible] = React.useState(false);
        const [error, setError] = React.useState('');

        const search = async (event) => {
            event.preventDefault();
            const queryText = query.trim();
            if (!queryText) return;

            setLoading(true);
            setError('');

            try {
                const response = await fetch('/api/search/vibe-match', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ query: queryText })
                });

                if (!response.ok) {
                    throw new Error('Failed to search vibe-match API');
                }

                const payload = await response.json();
                const data = Array.isArray(payload.results) ? payload.results : [];
                setResults(data);
                if (payload.fallback) setError('AI search is unavailable—showing standard keyword results instead.');
            } catch (err) {
                setError('Unable to load results right now.');
                setResults([]);
            } finally {
                setLoading(false);
            }
        };

        const showFilterFallback = () => {
            const filterSection = document.getElementById('filters');
            if (filterSection) {
                filterSection.style.display = 'block';
            }
            setFiltersVisible(true);
        };

        const hideFilterFallback = () => {
            const filterSection = document.getElementById('filters');
            if (filterSection) {
                filterSection.style.display = 'none';
            }
            setFiltersVisible(false);
        };

        return React.createElement('section', { className: 'vibe-ai-search-panel' },
            React.createElement('div', { className: 'vibe-topbar' },
                React.createElement('div', { className: 'vibe-mode-switch' },
                    React.createElement('button', {
                        type: 'button',
                        className: 'vibe-mode-btn' + (filtersVisible ? '' : ' active'),
                        onClick: hideFilterFallback
                    }, 'Vibe Search'),
                    React.createElement('button', {
                        type: 'button',
                        className: 'vibe-mode-btn' + (filtersVisible ? ' active' : ''),
                        onClick: showFilterFallback
                    }, 'Filters')
                )
            ),
            React.createElement('div', { className: 'vibe-search-wrap' },
                React.createElement('form', { className: 'vibe-search-form', onSubmit: search },
                    React.createElement('div', { className: 'vibe-input-shell' },
                        React.createElement('input', {
                            className: 'vibe-search-input',
                            type: 'text',
                            placeholder: 'Describe your ideal stay...',
                            value: query,
                            onChange: (e) => setQuery(e.target.value)
                        }),
                        React.createElement('button', {
                            className: 'vibe-search-submit',
                            type: 'submit',
                            disabled: loading
                        }, loading ? 'Searching...' : 'Search')
                    )
                ),
                loading && React.createElement('div', { className: 'vibe-skeleton-grid' },
                    React.createElement('div', { className: 'vibe-skeleton-card' },
                        React.createElement('div', { className: 'vibe-skeleton-image' }),
                        React.createElement('div', { className: 'vibe-skeleton-line' }),
                        React.createElement('div', { className: 'vibe-skeleton-line short' })
                    ),
                    React.createElement('div', { className: 'vibe-skeleton-card' },
                        React.createElement('div', { className: 'vibe-skeleton-image' }),
                        React.createElement('div', { className: 'vibe-skeleton-line' }),
                        React.createElement('div', { className: 'vibe-skeleton-line short' })
                    ),
                    React.createElement('div', { className: 'vibe-skeleton-card' },
                        React.createElement('div', { className: 'vibe-skeleton-image' }),
                        React.createElement('div', { className: 'vibe-skeleton-line' }),
                        React.createElement('div', { className: 'vibe-skeleton-line short' })
                    )
                ),
                !loading && React.createElement('div', { className: 'vibe-result-grid' },
                    results.map((listing) => {
                        const imgUrl = listing.image && listing.image.url ? listing.image.url : '/images/default-listing.jpg';
                        return React.createElement('article', { className: 'vibe-result-card', key: listing._id },
                            React.createElement('div', { className: 'vibe-result-image' },
                                React.createElement('img', { src: imgUrl, alt: listing.title || 'Listing photo' })
                            ),
                            React.createElement('div', { className: 'vibe-result-content' },
                                React.createElement('div', { className: 'vibe-result-head' },
                                    React.createElement('h3', null, listing.title || 'Listing'),
                                    React.createElement('span', { className: 'vibe-price' }, '₹' + Number(listing.price || 0).toLocaleString('en-IN') + '/night')
                                ),
                                React.createElement('p', { className: 'vibe-location' }, (listing.location || 'Unknown location') + ', ' + (listing.country || '')),
                                React.createElement('p', { className: 'vibe-amenities' }, (listing.amenities || []).join(', ') || 'No amenities listed'),
                                React.createElement('div', { className: 'vibe-why-line' },
                                    React.createElement('span', { className: 'vibe-why-label' }, 'Why this matches'),
                                    React.createElement('span', { className: 'vibe-why-text' }, listing.explanation || 'This listing fits your stay preference.')
                                ),
                                React.createElement('a', { className: 'btn btn-outline-primary btn-sm vibe-view-link', href: '/listings/' + listing._id }, 'View listing')
                            )
                        );
                    })
                ),
                error && React.createElement('div', { className: 'vibe-error-message' }, error)
            )
        );
    };

    const root = ReactDOM.createRoot(mount);
    root.render(React.createElement(VibeSearch));
});
