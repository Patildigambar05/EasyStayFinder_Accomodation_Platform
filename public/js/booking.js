// Booking form functionality
document.addEventListener('DOMContentLoaded', function() {
    const bookingForm = document.querySelector('.booking-form');
    if (bookingForm) {
        const checkInInput = document.getElementById('checkIn');
        const checkOutInput = document.getElementById('checkOut');
        const totalPriceElement = document.getElementById('totalPrice');
        const totalPriceInput = document.getElementById('totalPriceInput');
        const priceElement = document.querySelector('.price-display');
        const pricePerNight = priceElement ? parseInt(priceElement.dataset.price) : 0;

        // Set minimum dates
        const today = new Date().toISOString().split('T')[0];
        checkInInput.min = today;
        
        function updateTotalPrice() {
            if (checkInInput.value && checkOutInput.value) {
                const checkIn = new Date(checkInInput.value);
                const checkOut = new Date(checkOutInput.value);
                
                if (checkOut > checkIn) {
                    const nights = Math.floor((checkOut - checkIn) / (1000 * 60 * 60 * 24));
                    const total = nights * pricePerNight;
                    totalPriceElement.textContent = `₹${total.toLocaleString("en-IN")} (${nights} night${nights > 1 ? 's' : ''})`;
                    totalPriceInput.value = total;
                    return true;
                } else {
                    totalPriceElement.textContent = 'Check-out date must be after check-in date';
                    totalPriceInput.value = '';
                }
            } else {
                totalPriceElement.textContent = 'Select dates to see total price';
                totalPriceInput.value = '';
            }
            return false;
        }

        checkInInput.addEventListener('change', function() {
            // Set minimum check-out date to be the day after check-in
            const nextDay = new Date(this.value);
            nextDay.setDate(nextDay.getDate() + 1);
            checkOutInput.min = nextDay.toISOString().split('T')[0];
            
            // Clear check-out date if it's before check-in date
            if (checkOutInput.value && new Date(checkOutInput.value) <= new Date(this.value)) {
                checkOutInput.value = '';
            }
            updateTotalPrice();
        });

        checkOutInput.addEventListener('change', updateTotalPrice);

        async function checkAvailability(listingId, checkIn, checkOut) {
            try {
                const response = await fetch(`/bookings/check-availability/${listingId}?checkIn=${checkIn}&checkOut=${checkOut}`);
                const data = await response.json();
                return data.available;
            } catch (error) {
                console.error('Error checking availability:', error);
                return false;
            }
        }

        bookingForm.addEventListener('submit', async function(e) {
            e.preventDefault();

            if (!checkInInput.value || !checkOutInput.value) {
                alert('Please select both check-in and check-out dates');
                return;
            }

            if (!updateTotalPrice()) {
                alert('Please select valid dates for your booking');
                return;
            }

            // Get the listing ID from the form action URL
            const listingId = this.action.split('/').slice(-2)[0];

            // Check availability before submitting
            const isAvailable = await checkAvailability(
                listingId,
                checkInInput.value,
                checkOutInput.value
            );

            if (!isAvailable) {
                alert('Sorry, these dates are no longer available. Please select different dates.');
                return;
            }

            // If everything is valid, submit the form
            this.submit();
        });
    }
});