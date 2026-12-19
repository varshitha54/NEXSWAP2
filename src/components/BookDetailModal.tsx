import { useCallback, useEffect, useState } from 'react';
import {
  X,
  Heart,
  MessageSquare,
  Repeat,
  ShoppingBag,
  Flag,
  Star,
  MapPin,
} from 'lucide-react';
import type { BookItem, ReviewItem } from '../types';
import { formatInr, formatDate } from '../types';
import { BookCover } from './BookCover';
import { authFetch } from '../lib/firebase';

interface BookDetailModalProps {
  bookId: number;
  currentUserId: number | null;
  isWishlisted: boolean;
  onClose: () => void;
  onToggleWishlist: (bookId: number) => void;
  onAddToCart: (bookId: number) => void;
  onBuyNow: (bookId: number) => void;
  onRequestExchange: (book: BookItem) => void;
  onChatSeller: (sellerId: number, bookId: number) => void;
  onSelectBook: (bookId: number) => void;
  onReviewsChanged?: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function BookDetailModal({
  bookId,
  currentUserId,
  isWishlisted,
  onClose,
  onToggleWishlist,
  onAddToCart,
  onBuyNow,
  onRequestExchange,
  onChatSeller,
  onSelectBook,
  onReviewsChanged,
  onToast,
}: BookDetailModalProps) {
  const [book, setBook] = useState<BookItem | null>(null);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [sellerReviews, setSellerReviews] = useState<ReviewItem[]>([]);
  const [similar, setSimilar] = useState<BookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState(0);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('');

  // Review composer state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadBookDetails = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/books/${bookId}`);
      const data = await res.json();
      setBook(data.book ?? null);
      setReviews(data.reviews ?? []);
      setSellerReviews(data.sellerReviews ?? []);
      setSimilar(data.similar ?? []);
    } catch {
      onToast('Unable to load book details.', true);
    } finally {
      setLoading(false);
    }
  }, [bookId, onToast]);

  useEffect(() => {
    setActiveImage(0);
    loadBookDetails();
  }, [loadBookDetails]);

  const userHasReviewed = Boolean(
    currentUserId && reviews.some((r) => r.reviewerId === currentUserId),
  );

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId) {
      onToast('Sign in to report a listing.', true);
      return;
    }
    try {
      const res = await authFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'book',
          targetId: bookId,
          reason: reportReason,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error);
      }
      onToast('Report submitted for review.');
      setShowReport(false);
      setReportReason('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not submit report.', true);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!book || !currentUserId) {
      onToast('Please sign in to submit a review.', true);
      return;
    }
    setSubmittingReview(true);
    try {
      const res = await authFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          bookId: book.id,
          targetUserId: book.sellerId,
          rating: reviewRating,
          comment: reviewComment.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save review.');
      onToast('Review published.');
      setReviewComment('');
      setReviewRating(5);
      await loadBookDetails();
      onReviewsChanged?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save review.', true);
    } finally {
      setSubmittingReview(false);
    }
  };

  const renderStars = (count: number, size = 'h-3.5 w-3.5') => (
    <span className="inline-flex items-center gap-0.5 text-[#B45309]" aria-label={`${count} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={size}
          fill={star <= Math.round(count) ? 'currentColor' : 'none'}
        />
      ))}
    </span>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-[#FAF9F6] border border-[#E6E3DC] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close book details"
          className="sticky top-4 float-right mr-4 mt-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white border border-[#E6E3DC] text-[#171614] hover:bg-[#F0EDE6]"
        >
          <X className="h-4 w-4" />
        </button>

        {loading || !book ? (
          <div className="p-16 text-center text-sm text-[#5C5852]">
            {loading ? 'Loading listing details...' : 'Listing unavailable.'}
          </div>
        ) : (
          <div className="p-6 md:p-10">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
              {/* Gallery */}
              <div className="md:col-span-5 space-y-3">
                <div className="aspect-[3/4] w-full border border-[#E6E3DC] overflow-hidden bg-white">
                  <BookCover
                    src={book.images?.[activeImage]}
                    title={book.title}
                    author={book.author}
                    className="h-full w-full"
                  />
                </div>
                {book.images && book.images.length > 1 && (
                  <div className="flex gap-2">
                    {book.images.map((img, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActiveImage(idx)}
                        className={`h-16 w-12 overflow-hidden border ${
                          activeImage === idx ? 'border-[#1B4332]' : 'border-[#E6E3DC]'
                        }`}
                      >
                        <img
                          src={img}
                          alt={`${book.title} view ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Purchase & Exchange Module */}
              <div className="md:col-span-7 space-y-5">
                <div>
                  <p className="text-xs text-[#5C5852]">
                    {book.categoryName || 'General'} · {book.condition}
                    {book.isbn ? ` · ISBN ${book.isbn}` : ''}
                  </p>
                  <h2 className="mt-2 font-display text-3xl font-medium leading-tight text-[#171614]">
                    {book.title}
                  </h2>
                  <p className="mt-1 text-base text-[#5C5852]">by {book.author}</p>
                  {book.reviewCount && book.reviewCount > 0 && book.avgRating ? (
                    <div className="mt-2 flex items-center gap-2 text-xs text-[#5C5852]">
                      {renderStars(book.avgRating)}
                      <span className="font-mono font-medium text-[#171614] tabular-nums">
                        {book.avgRating.toFixed(1)}
                      </span>
                      <span className="tabular-nums">
                        ({book.reviewCount} {book.reviewCount === 1 ? 'review' : 'reviews'})
                      </span>
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-baseline gap-4 border-y border-[#E6E3DC] py-4">
                  <p className="font-mono text-2xl font-medium text-[#171614] tabular-nums">
                    {book.listingType === 'exchange'
                      ? 'Available for Exchange'
                      : formatInr(book.priceInr)}
                  </p>
                  <span className="text-xs text-[#5C5852]">
                    {book.quantity > 0 ? `${book.quantity} in stock` : 'Sold out'}
                    {' · '}
                    {book.listingType === 'both'
                      ? 'Buy or Exchange'
                      : book.listingType === 'exchange'
                        ? 'Exchange only'
                        : 'Sale only'}
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-[#3B3834]">
                  {book.description || 'No description provided by the seller.'}
                </p>

                <div className="flex items-center gap-2 text-sm text-[#5C5852]">
                  <MapPin className="h-4 w-4 text-[#1B4332] shrink-0" />
                  <span>Approximate location: {book.locationLabel}</span>
                </div>

                {/* Seller summary */}
                <div className="flex items-center justify-between gap-4 border border-[#E6E3DC] bg-white p-4">
                  <div className="min-w-0">
                    <p className="text-xs text-[#5C5852]">Listed by</p>
                    <p className="text-sm font-semibold text-[#171614] truncate">
                      {book.sellerName}
                    </p>
                    <p className="text-xs text-[#5C5852] mt-0.5 flex items-center gap-1">
                      {book.sellerRating ? (
                        <>
                          <Star className="h-3.5 w-3.5 text-[#B45309]" fill="currentColor" />
                          <span className="tabular-nums">
                            {book.sellerRating} ({book.sellerReviewCount} seller{' '}
                            {book.sellerReviewCount === 1 ? 'review' : 'reviews'})
                          </span>
                        </>
                      ) : (
                        <span>No seller reviews yet</span>
                      )}
                    </p>
                  </div>
                  {currentUserId !== book.sellerId && (
                    <button
                      type="button"
                      onClick={() => onChatSeller(book.sellerId, book.id)}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#171614] border border-[#E6E3DC] hover:border-[#171614] transition-colors whitespace-nowrap shrink-0"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Chat with Seller
                    </button>
                  )}
                </div>

                {/* Action buttons for buyers */}
                {currentUserId !== book.sellerId && book.quantity > 0 && (
                  <div className="flex flex-wrap gap-3 pt-1">
                    {book.listingType !== 'exchange' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onBuyNow(book.id)}
                          className="flex-1 min-w-[140px] px-5 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225] transition-colors whitespace-nowrap"
                        >
                          Buy Now
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddToCart(book.id)}
                          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium border border-[#1B4332] text-[#1B4332] hover:bg-[#EDF4F0] transition-colors whitespace-nowrap"
                        >
                          <ShoppingBag className="h-4 w-4" />
                          Add to Cart
                        </button>
                      </>
                    )}
                    {(book.listingType === 'exchange' || book.listingType === 'both') && (
                      <button
                        type="button"
                        onClick={() => onRequestExchange(book)}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium border border-[#171614] text-[#171614] hover:bg-[#171614] hover:text-white transition-colors whitespace-nowrap"
                      >
                        <Repeat className="h-4 w-4" />
                        Request Exchange
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleWishlist(book.id)}
                      aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                      className={`inline-flex items-center justify-center px-3.5 py-2.5 border transition-colors ${
                        isWishlisted
                          ? 'border-[#B91C1C] text-[#B91C1C] bg-red-50/60'
                          : 'border-[#E6E3DC] text-[#5C5852] hover:text-[#171614]'
                      }`}
                    >
                      <Heart className="h-4 w-4" fill={isWishlisted ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                )}

                {currentUserId !== book.sellerId && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setShowReport((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs text-[#5C5852] hover:text-[#B91C1C]"
                    >
                      <Flag className="h-3 w-3" />
                      Report this listing
                    </button>
                    {showReport && (
                      <form onSubmit={handleReport} className="mt-3 flex gap-2">
                        <input
                          type="text"
                          required
                          minLength={5}
                          value={reportReason}
                          onChange={(e) => setReportReason(e.target.value)}
                          placeholder="Describe the issue with this listing..."
                          className="flex-1 bg-white border border-[#E6E3DC] px-3 py-2 text-xs"
                        />
                        <button
                          type="submit"
                          className="px-4 py-2 text-xs font-medium bg-[#B91C1C] text-white"
                        >
                          Submit
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Book Ratings & Reviews */}
            <div className="mt-10 pt-8 border-t border-[#E6E3DC] space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h3 className="font-display text-xl text-[#171614]">Ratings &amp; Reviews</h3>
                  <p className="text-xs text-[#5C5852] mt-1">
                    {reviews.length > 0 && book.avgRating
                      ? `${book.avgRating.toFixed(1)} average from ${reviews.length} ${reviews.length === 1 ? 'review' : 'reviews'}`
                      : 'Be the first reader to rate and review this book listing.'}
                  </p>
                </div>
                {reviews.length > 0 && book.avgRating ? (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-2xl font-medium text-[#171614] tabular-nums">
                      {book.avgRating.toFixed(1)}
                    </span>
                    {renderStars(book.avgRating, 'h-4 w-4')}
                  </div>
                ) : null}
              </div>

              {/* Write a Review form */}
              {currentUserId && currentUserId !== book.sellerId && !userHasReviewed && (
                <form
                  onSubmit={handleSubmitReview}
                  className="bg-white border border-[#E6E3DC] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm font-medium text-[#171614]">Write a Review</p>
                    <div className="flex items-center gap-1" role="group" aria-label="Select rating">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReviewRating(star)}
                          aria-label={`Rate ${star} ${star === 1 ? 'star' : 'stars'}`}
                          className="p-0.5 text-[#B45309] transition-transform hover:scale-110"
                        >
                          <Star
                            className="h-5 w-5"
                            fill={star <= reviewRating ? 'currentColor' : 'none'}
                          />
                        </button>
                      ))}
                      <span className="ml-2 font-mono text-xs text-[#5C5852] tabular-nums">
                        {reviewRating}/5
                      </span>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Share thoughts on the book, edition quality, or seller accuracy..."
                    maxLength={800}
                    className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submittingReview}
                      className="px-5 py-2 text-xs font-medium bg-[#1B4332] text-white hover:bg-[#143225] disabled:opacity-60"
                    >
                      {submittingReview ? 'Publishing...' : 'Submit Review'}
                    </button>
                  </div>
                </form>
              )}

              {!currentUserId && (
                <p className="text-xs text-[#5C5852] bg-white border border-[#E6E3DC] px-4 py-3">
                  Sign in to rate this book and share your review with other readers.
                </p>
              )}

              {reviews.length > 0 && (
                <div className="divide-y divide-[#E6E3DC] bg-white border border-[#E6E3DC]">
                  {reviews.map((r) => (
                    <div key={r.id} className="p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2.5">
                          <span className="font-medium text-[#171614]">{r.reviewerName}</span>
                          {renderStars(r.rating)}
                          <span className="text-[#5C5852]">{formatDate(r.createdAt)}</span>
                        </div>
                      </div>
                      {r.comment && (
                        <p className="text-sm leading-relaxed text-[#3B3834]">{r.comment}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Additional seller reviews not tied to this specific book */}
              {sellerReviews.filter((sr) => sr.bookId !== book.id).length > 0 && (
                <div className="pt-4">
                  <h4 className="text-xs font-medium text-[#5C5852] uppercase tracking-wide mb-2">
                    Other reviews for {book.sellerName}
                  </h4>
                  <div className="divide-y divide-[#E6E3DC]">
                    {sellerReviews
                      .filter((sr) => sr.bookId !== book.id)
                      .slice(0, 5)
                      .map((r) => (
                        <div key={r.id} className="py-3">
                          <div className="flex items-center justify-between text-xs text-[#5C5852]">
                            <span className="font-medium text-[#171614]">{r.reviewerName}</span>
                            <span>
                              {r.rating}/5 · {formatDate(r.createdAt)}
                            </span>
                          </div>
                          {r.comment && <p className="mt-1 text-sm text-[#3B3834]">{r.comment}</p>}
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>

            {/* Similar Books */}
            {similar.length > 0 && (
              <div className="mt-10 pt-8 border-t border-[#E6E3DC]">
                <h3 className="font-display text-xl text-[#171614]">Similar Titles</h3>
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-5">
                  {similar.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSelectBook(s.id)}
                      className="text-left border border-[#E6E3DC] bg-white p-3 hover:border-[#1B4332] transition-colors"
                    >
                      <p className="font-display text-sm font-medium text-[#171614] line-clamp-1">
                        {s.title}
                      </p>
                      <p className="text-xs text-[#5C5852] line-clamp-1">{s.author}</p>
                      <p className="mt-2 font-mono text-xs text-[#171614] tabular-nums">
                        {s.listingType === 'exchange' ? 'Exchange' : formatInr(s.priceInr)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
