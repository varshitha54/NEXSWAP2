import { Heart, Star } from 'lucide-react';
import type { BookItem } from '../types';
import { formatInr } from '../types';
import { BookCover } from './BookCover';

interface BookCardProps {
  book: BookItem;
  isWishlisted: boolean;
  onSelect: (book: BookItem) => void;
  onToggleWishlist: (bookId: number) => void;
  onQuickAdd?: (book: BookItem) => void;
}

export function BookCard({
  book,
  isWishlisted,
  onSelect,
  onToggleWishlist,
  onQuickAdd,
}: BookCardProps) {
  const modeLabel =
    book.listingType === 'both'
      ? 'Buy or Exchange'
      : book.listingType === 'exchange'
        ? 'Exchange'
        : 'For Sale';

  return (
    <article
      className="group flex flex-col bg-white border border-[#E6E3DC] transition-transform duration-200 ease-out hover:-translate-y-0.5 cursor-pointer"
      onClick={() => onSelect(book)}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden">
        <BookCover
          src={book.images?.[0]}
          title={book.title}
          author={book.author}
          className="h-full w-full"
        />
        <button
          type="button"
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleWishlist(book.id);
          }}
          className={`absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 border border-[#E6E3DC] transition-colors ${
            isWishlisted ? 'text-[#B91C1C]' : 'text-[#5C5852] hover:text-[#171614]'
          }`}
        >
          <Heart className="h-4 w-4" fill={isWishlisted ? 'currentColor' : 'none'} />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <p className="text-xs text-[#5C5852] truncate">
          {book.categoryName || 'General'} · {book.condition} · {modeLabel}
        </p>
        <h3 className="mt-1.5 font-display text-[17px] font-medium leading-snug text-[#171614] line-clamp-2">
          {book.title}
        </h3>
        <p className="mt-0.5 text-sm text-[#5C5852] truncate">{book.author}</p>
        {book.reviewCount && book.reviewCount > 0 && book.avgRating ? (
          <p className="mt-2 inline-flex items-center gap-1 text-xs text-[#5C5852]">
            <Star className="h-3.5 w-3.5 text-[#B45309]" fill="currentColor" />
            <span className="font-mono font-medium text-[#171614] tabular-nums">
              {book.avgRating.toFixed(1)}
            </span>
            <span className="tabular-nums">({book.reviewCount})</span>
          </p>
        ) : null}

        <div className="mt-auto pt-4 flex items-center justify-between gap-2 border-t border-[#F0EDE6]">
          <div className="min-w-0">
            <p className="font-mono text-sm font-medium text-[#171614] tabular-nums">
              {book.listingType === 'exchange' ? 'Swap only' : formatInr(book.priceInr)}
              <span className="ml-2 text-[11px] font-normal text-[#5C5852]">
                {book.quantity > 0 ? `${book.quantity} left` : 'Sold out'}
              </span>
            </p>
            <p className="text-xs text-[#5C5852] truncate">
              {book.locationLabel}
              {book.distanceKm !== null && book.distanceKm !== undefined
                ? ` · ${book.distanceKm} km`
                : ''}
            </p>
          </div>
          {onQuickAdd && book.listingType !== 'exchange' && book.quantity > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickAdd(book);
              }}
              className="shrink-0 whitespace-nowrap px-3 py-1.5 text-xs font-medium text-[#1B4332] border border-[#1B4332] hover:bg-[#1B4332] hover:text-white transition-colors"
            >
              Add to Cart
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
