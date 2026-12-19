import { useEffect, useState } from 'react';
import { LocateFixed, Upload, X } from 'lucide-react';
import type { BookItem, Category } from '../types';
import { authFetch } from '../lib/firebase';

interface SellBookFormProps {
  categories: Category[];
  editingBook?: BookItem | null;
  onSaved: (savedBook?: BookItem) => void;
  onCancel?: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function SellBookForm({
  categories,
  editingBook,
  onSaved,
  onCancel,
  onToast,
}: SellBookFormProps) {
  const [title, setTitle] = useState(editingBook?.title ?? '');
  const [author, setAuthor] = useState(editingBook?.author ?? '');
  const [isbn, setIsbn] = useState(editingBook?.isbn ?? '');
  const [categoryId, setCategoryId] = useState<string>(
    editingBook?.categoryId ? String(editingBook.categoryId) : String(categories[0]?.id ?? ''),
  );
  const [description, setDescription] = useState(editingBook?.description ?? '');
  const [condition, setCondition] = useState(editingBook?.condition ?? 'Good');
  const [priceInr, setPriceInr] = useState(String(editingBook?.priceInr ?? 450));
  const [quantity, setQuantity] = useState(String(editingBook?.quantity ?? 1));
  const [listingType, setListingType] = useState(editingBook?.listingType ?? 'both');
  const [locationLabel, setLocationLabel] = useState(editingBook?.locationLabel ?? '');
  const [latitude, setLatitude] = useState<number | null>(editingBook?.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(editingBook?.longitude ?? null);
  const [images, setImages] = useState<string[]>(editingBook?.images ?? []);
  const [busy, setBusy] = useState(false);

  const resetForm = () => {
    setTitle('');
    setAuthor('');
    setIsbn('');
    setCategoryId(String(categories[0]?.id ?? ''));
    setDescription('');
    setCondition('Good');
    setPriceInr('450');
    setQuantity('1');
    setListingType('both');
    setLocationLabel('');
    setLatitude(null);
    setLongitude(null);
    setImages([]);
  };

  useEffect(() => {
    if (editingBook) {
      setTitle(editingBook.title ?? '');
      setAuthor(editingBook.author ?? '');
      setIsbn(editingBook.isbn ?? '');
      setCategoryId(editingBook.categoryId ? String(editingBook.categoryId) : String(categories[0]?.id ?? ''));
      setDescription(editingBook.description ?? '');
      setCondition(editingBook.condition ?? 'Good');
      setPriceInr(String(editingBook.priceInr ?? 450));
      setQuantity(String(editingBook.quantity ?? 1));
      setListingType(editingBook.listingType ?? 'both');
      setLocationLabel(editingBook.locationLabel ?? '');
      setLatitude(editingBook.latitude ?? null);
      setLongitude(editingBook.longitude ?? null);
      setImages(editingBook.images ?? []);
    } else {
      resetForm();
    }
  }, [editingBook?.id]);

  const handleImageFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 4 - images.length);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        if (result) {
          setImages((prev) => [...prev.slice(0, 3), result]);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      onToast('Geolocation is not supported by your browser.', true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude);
        setLongitude(pos.coords.longitude);
        if (!locationLabel) setLocationLabel('Current Area');
        onToast('Location attached (shown approximately to buyers).');
      },
      () => onToast('Location permission denied. You can enter a neighborhood manually.', true),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        title,
        author,
        isbn,
        categoryId: categoryId ? Number(categoryId) : null,
        description,
        condition,
        priceInr: listingType === 'exchange' ? 0 : Math.max(0, Number(priceInr)),
        quantity: Math.max(1, Number(quantity)),
        listingType,
        images,
        locationLabel,
        latitude,
        longitude,
      };
      const url = editingBook ? `/api/books/${editingBook.id}` : '/api/books';
      const method = editingBook ? 'PATCH' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save listing');
      onToast(editingBook ? 'Listing updated.' : 'Your book is now live on NexSwap.');
      if (!editingBook) {
        resetForm();
      }
      onSaved(data.book);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white border border-[#E6E3DC] p-6 md:p-8 space-y-6">
      <div className="border-b border-[#F0EDE6] pb-4 flex items-center justify-between">
        <div>
          <h2 className="font-display text-2xl text-[#171614]">
            {editingBook ? 'Edit Book Listing' : 'List a Book for Sale or Exchange'}
          </h2>
          <p className="text-sm text-[#5C5852] mt-1">
            Exact home addresses are never shown publicly. Only approximate neighborhood area is visible.
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-xs text-[#5C5852] hover:text-[#171614]"
          >
            Cancel
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div>
          <label className="block text-xs font-medium text-[#171614] mb-1.5">Book title *</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Operating System Concepts"
            className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#171614] mb-1.5">Author name *</label>
          <input
            type="text"
            required
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="e.g., Abraham Silberschatz"
            className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#171614] mb-1.5">ISBN number</label>
          <input
            type="text"
            value={isbn}
            onChange={(e) => setIsbn(e.target.value)}
            placeholder="978-..."
            className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#171614] mb-1.5">Category</label>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#171614] mb-1.5">Listing mode *</label>
          <select
            value={listingType}
            onChange={(e) => setListingType(e.target.value)}
            className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
          >
            <option value="both">Both Sale &amp; Exchange</option>
            <option value="sell">Sale Only</option>
            <option value="exchange">Exchange Only</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#171614] mb-1.5">Condition *</label>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value)}
            className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
          >
            <option value="New">New</option>
            <option value="Like New">Like New</option>
            <option value="Good">Good</option>
            <option value="Fair">Fair</option>
          </select>
        </div>
        {listingType !== 'exchange' && (
          <div>
            <label className="block text-xs font-medium text-[#171614] mb-1.5">
              Selling price (INR) *
            </label>
            <input
              type="number"
              required
              min={0}
              value={priceInr}
              onChange={(e) => setPriceInr(e.target.value)}
              className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6] font-mono"
            />
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-[#171614] mb-1.5">
            Available quantity *
          </label>
          <input
            type="number"
            required
            min={1}
            max={100}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6] font-mono"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#171614] mb-1.5">
          Approximate location / neighborhood *
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            required
            value={locationLabel}
            onChange={(e) => setLocationLabel(e.target.value)}
            placeholder="e.g., Indiranagar, Bengaluru"
            className="flex-1 border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
          />
          <button
            type="button"
            onClick={handleDetectLocation}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#1B4332] text-[#1B4332] hover:bg-[#EDF4F0] whitespace-nowrap"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            Use My Location
          </button>
        </div>
        {latitude !== null && longitude !== null && (
          <p className="mt-1 text-xs text-[#5C5852]">
            Coordinates saved for nearby discovery (publicly rounded for privacy).
          </p>
        )}
      </div>

      <div>
        <label className="block text-xs font-medium text-[#171614] mb-1.5">Description</label>
        <textarea
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe edition, highlights, annotations, or preferred swap titles..."
          className="w-full border border-[#E6E3DC] px-3 py-2.5 text-sm bg-[#FAF9F6]"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-[#171614] mb-1.5">
          Book images (up to 4)
        </label>
        <div className="flex flex-wrap gap-3 items-center">
          {images.map((src, idx) => (
            <div key={idx} className="relative h-24 w-20 border border-[#E6E3DC] overflow-hidden">
              <img src={src} alt={`Upload ${idx + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                className="absolute top-1 right-1 bg-white/90 p-0.5 border border-[#E6E3DC]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          {images.length < 4 && (
            <label className="flex h-24 w-28 cursor-pointer flex-col items-center justify-center border border-dashed border-[#B7B2A8] bg-[#FAF9F6] text-xs text-[#5C5852] hover:border-[#1B4332]">
              <Upload className="h-4 w-4 mb-1" />
              <span>Add photo</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handleImageFiles}
                className="hidden"
              />
            </label>
          )}
        </div>
      </div>

      <div className="flex justify-end gap-3 pt-2 border-t border-[#F0EDE6]">
        <button
          type="submit"
          disabled={busy}
          className="px-6 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225] disabled:opacity-60"
        >
          {busy ? 'Saving...' : editingBook ? 'Save Changes' : 'Publish Listing'}
        </button>
      </div>
    </form>
  );
}
