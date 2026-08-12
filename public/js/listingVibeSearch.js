document.addEventListener('DOMContentLoaded', () => {
    const listingGrid = document.querySelector('.row.row-cols-lg-3.row-cols-md-2.row-cols-sm-1.mt-3');
    if (!listingGrid) return;

    const searchPanel = document.createElement('section');
    searchPanel.className = 'vibe-search-panel';
    searchPanel.innerHTML = `
        <div class="vibe-search-topbar">
            <div class="vibe-mode-switches">
                <button type="button" class="vibe-mode-button active" data-mode="ai">Vibe search</button>
                <button type="button" class="vibe-mode-button" data-mode="filters">Filters</button>
            </div>
        </div>
        <div class="vibe-search-content">
            <form id="vibeSearchForm" class="vibe-search-form">
                <label for="vibeSearchInput" class="visually-hidden">Describe your ideal stay</label>
                <div class="input-shell">
                    <input id="vibeSearchInput" class="vibe-search-input" type="text" placeholder="Describe your ideal stay..." autocomplete="off" />
                    <button type="submit" class="vibe-search-button">
                        <span class="d-none d-md-inline">Search</span>
                        <span aria-hidden="true">→</span>
                    </button>
                </div>
            </form>
            <div class="vibe-search-results" id="vibeSearchResults"></div>
        </div>
    `;

    const filterSection = document.getElementById('filters');
    if (filterSection) {
        filterSection.style.display = 'none';
    }

    const greeting = document.createElement('div');
    greeting.className = 'vibe-search-greeting';
    greeting.innerHTML = '<span>Let’s find your next stay</span>';

    listingGrid.insertAdjacentElement('beforeend', searchPanel);

    const form = document.getElementById('vibeSearchForm');
    const input = document.getElementById('vibeSearchInput');
    const resultsHost = document.getElementById('vibeSearchResults');

    const filterModeButton = searchPanel.querySelector('[data-mode="filters"]');
    const aiModeButton = searchPanel.querySelector('[data-mode="ai"]');

    const enableFilterMode = () => {
        if (filterSection) {
            filterSection.style.display = 'block';
        }
        searchPanel.classList.add('filters-open');
        filterModeButton.classList.add('active');
        aiModeButton.classList.remove('active');
    };

    const enableAiMode = () => {
        if (filterSection) {
            filterSection.style.display = 'none';
        }
        searchPanel.classList.remove('filters-open');
        aiModeButton.classList.add('active');
        filterModeButton.classList.remove('active');
    };

    filterModeButton.addEventListener('click', () => enableFilterMode());
    aiModeButton.addEventListener('click', () => enableAiMode());

    const startSkeleton = () => {
        resultsHost.innerHTML = `
            <div class="vibe-skeleton-wrapper">
                <div class="vibe-skeleton-card">
                    <div class="vibe-skeleton-img"></div>
                    <div class="vibe-skeleton-line"></div>
                    <div class="vibe-skeleton-line short"></div>
                </div>
                <div class="vibe-skeleton-card">
                    <div class="vibe-skeleton-img"></div>
                    <div class="vibe-skeleton-line"></div>
                    <div class="vibe-skeleton-line short"></div>
                </div>
                <div class="vibe-skeleton-card">
                    <div class="vibe-skeleton-img"></div>
                    <div class="vibe-skeleton-line"></div>
                    <div class="vibe-skeleton-line short"></div>
                </div>
            </div>
        `;
    };

    const renderResults = (data) => {
        const results = Array.isArray(data && data.results) ? data.results : [];

        if (results.length === 0) {
            resultsHost.innerHTML = `<div class="no-results">No matching stays found.</div>`;
            return;
        }

        resultsHost.innerHTML = results.map(l => {
            const imageUrl = l.image && l.image.url ? l.image.url : '/images/default-listing.jpg';
            const title = l.title || 'Listing';
            const location = l.location || 'Unknown location';
            const country = l.country || '';
            const price = Number(l.price || 0);
            const amenities = Array.isArray(l.amenities) && l.amenities.length ? l.amenities.join(', ') : 'No amenities listed';
            const explanation = l.explanation || 'This stay aligns with your search.';
            return `
                <article class="vibe-result-card">
                    <div class="vibe-result-image">
                        <img src="${imageUrl}" alt="${title}" />
                    </div>
                    <div class="vibe-result-body">
                        <div class="vibe-result-title-row">
                            <h3>${title}</h3>
                            <span class="vibe-price">₹${Number(price).toLocaleString('en-IN')}/night</span>
                        </div>
                        <div class="vibe-location">${location}, ${country}</div>
                        <div class="vibe-amenities">${amenities}</div>
                        <div class="vibe-why-row">
                            <span class="vibe-why-label">Why this matches</span>
                            <span class="vibe-why-text">${explanation}</span>
                        </div>
                        <a class="vibe-details-link" href="/listings/${l._id}">View details</a>
                    </div>
                </article>
            `;
        }).join('');
    };

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const query = input.value.trim();
        if (!query) return;

        startSkeleton();

        try {
            const response = await fetch('/api/search/vibe-match', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ query })
            });

            if (!response.ok) {
                throw new Error('Search request failed');
            }

            const data = await response.json();
            renderResults(data);
        } catch (err) {
            resultsHost.innerHTML = `<div class="search-error">Unable to load search results. Try the filter view as a fallback.</div>`;
        }
    });
});
