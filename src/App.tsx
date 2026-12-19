import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Search,
  MapPin,
  LocateFixed,
  Heart,
  ShoppingBag,
  MessageSquare,
  Bell,
  Shield,
  LogOut,
  Menu,
  X,
  CheckCircle2,
  Eye,
} from 'lucide-react';
import {
  auth,
  authFetch,
  getSessionToken,
  logOut,
  onSessionTokenChange,
} from './lib/firebase';
import {
  HERO_IMAGE,
  formatInr,
  type AppView,
  type BookItem,
  type CartSummary,
  type Category,
  type ChatMessage,
  type PublicConfig,
  type UserLocation,
  type UserProfile,
  type WishlistItem,
} from './types';
import { BookCard } from './components/BookCard';
import { BookDetailModal } from './components/BookDetailModal';
import { ExchangeModal } from './components/ExchangeModal';
import { NearbyMap } from './components/NearbyMap';
import { SellBookForm } from './components/SellBookForm';
import { CartView } from './components/CartView';
import { ChatView } from './components/ChatView';
import { DashboardView } from './components/DashboardView';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal, type AuthModalMode } from './components/AuthModal';

const DEFAULT_MAP_CENTER = { lat: 12.9352, lng: 77.6245 };

const EMPTY_CART: CartSummary = {
  items: [],
  subtotalInr: 0,
  deliveryInr: 0,
  discountInr: 0,
  appliedCoupon: '',
  couponError: '',
  totalInr: 0,
};

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [dashboardTab, setDashboardTab] = useState<string>('exchanges');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);

  const [categories, setCategories] = useState<Category[]>([]);
  const [books, setBooks] = useState<BookItem[]>([]);
  const [recommendations, setRecommendations] = useState<{
    nearbyBooks: BookItem[];
    nearbyExchanges: BookItem[];
    recentlyListed: BookItem[];
  }>({ nearbyBooks: [], nearbyExchanges: [], recentlyListed: [] });
  const [wishlistItems, setWishlistItems] = useState<WishlistItem[]>([]);
  const [cart, setCart] = useState<CartSummary>(EMPTY_CART);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedCondition, setSelectedCondition] = useState('');
  const [sortBy, setSortBy] = useState('latest');
  const [radiusKm, setRadiusKm] = useState<number | null>(25);
  const [nearbyDisplayMode, setNearbyDisplayMode] = useState<'map' | 'list'>('map');
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Modals & Chat
  const [activeBookId, setActiveBookId] = useState<number | null>(null);
  const [exchangeTargetBook, setExchangeTargetBook] = useState<BookItem | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [incomingChatMessage, setIncomingChatMessage] = useState<ChatMessage | null>(null);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  // Sell view state
  const [myListings, setMyListings] = useState<BookItem[]>([]);
  const [recentlyPublishedBook, setRecentlyPublishedBook] = useState<BookItem | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3600);
  }, []);

  const loadAccountData = useCallback(async () => {
    try {
      const [meRes, wlRes, cartRes] = await Promise.all([
        authFetch('/api/me'),
        authFetch('/api/wishlist'),
        authFetch('/api/cart'),
      ]);
      if (meRes.ok) {
        const meData = await meRes.json();
        setProfile(meData.profile);
        setLocation(meData.location);
        setUnreadNotifications(meData.unreadNotifications ?? 0);
        setUnreadMessages(meData.unreadMessages ?? 0);
        if (meData.location?.sharingEnabled && !userCoords) {
          setUserCoords({
            lat: meData.location.latitude,
            lng: meData.location.longitude,
          });
        }
      }
      if (wlRes.ok) {
        const wlData = await wlRes.json();
        setWishlistItems(wlData.items ?? []);
      }
      if (cartRes.ok) {
        setCart(await cartRes.json());
      }
    } catch {
      // Signed out or transient error
    }
  }, [userCoords]);

  const refreshCart = useCallback(async (coupon?: string) => {
    const query = coupon ? `?coupon=${encodeURIComponent(coupon)}` : '';
    const res = await authFetch(`/api/cart${query}`);
    if (res.ok) {
      setCart(await res.json());
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (selectedCategory) params.set('category', selectedCategory);
      if (selectedCondition) params.set('condition', selectedCondition);
      if (view === 'exchange') params.set('listingType', 'exchange');
      if (view === 'buy') params.set('listingType', 'sell');
      if (sortBy) params.set('sort', sortBy);

      const coords = userCoords ?? (view === 'nearby' ? DEFAULT_MAP_CENTER : null);
      if (coords) {
        params.set('lat', String(coords.lat));
        params.set('lng', String(coords.lng));
        if (view === 'nearby' && radiusKm) {
          params.set('radiusKm', String(radiusKm));
        }
      }

      const res = await fetch(`/api/books?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setBooks(data.books ?? []);
      }
    } catch {
      // Transient network error; keep current catalog displayed
    }
  }, [searchQuery, selectedCategory, selectedCondition, sortBy, view, userCoords, radiusKm]);

  const loadRecommendations = useCallback(async () => {
    try {
      const coords = userCoords ?? DEFAULT_MAP_CENTER;
      const res = await fetch(`/api/books/recommendations?lat=${coords.lat}&lng=${coords.lng}`);
      if (res.ok) {
        setRecommendations(await res.json());
      }
    } catch {
      // Transient network error
    }
  }, [userCoords]);

  const loadMyListings = useCallback(async () => {
    if (!profile) {
      setMyListings([]);
      return;
    }
    try {
      const res = await authFetch('/api/books?mine=true');
      if (res.ok) {
        const data = await res.json();
        setMyListings(data.books ?? []);
      }
    } catch {
      // ignore transient error
    }
  }, [profile]);

  useEffect(() => {
    fetch('/api/config/public')
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => {});
    fetch('/api/categories')
      .then((r) => r.json())
      .then((d) => setCategories(d.categories ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: number | null = null;

    const closeSocket = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };

    const connectSocketWithToken = (token: string, attempt = 0) => {
      if (cancelled || !token) return;
      closeSocket();
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
        wsRef.current = ws;
        ws.onopen = () => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'auth', token }));
          }
        };
        ws.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(evt.data);
            if (parsed.event === 'notification:new') {
              setUnreadNotifications((n) => n + 1);
              showToast(parsed.payload?.title || 'New notification');
            } else if (parsed.event === 'message:new') {
              setIncomingChatMessage(parsed.payload);
              setUnreadMessages((c) => c + 1);
            }
          } catch {
            // ignore malformed event
          }
        };
        ws.onerror = () => {
          // Proxy or transient socket error; onclose handles graceful retry
        };
        ws.onclose = () => {
          if (cancelled || wsRef.current !== ws) return;
          wsRef.current = null;
          if (attempt < 5 && getSessionToken() === token) {
            const delay = Math.min(15000, 1500 * Math.pow(2, attempt));
            reconnectTimer = window.setTimeout(() => {
              connectSocketWithToken(token, attempt + 1);
            }, delay);
          }
        };
      } catch {
        // WS fallback graceful
      }
    };

    const clearAccountState = () => {
      setProfile(null);
      setLocation(null);
      setWishlistItems([]);
      setCart(EMPTY_CART);
      setUnreadNotifications(0);
      setUnreadMessages(0);
      closeSocket();
    };

    const unsubSession = onSessionTokenChange(async (token) => {
      setAuthReady(true);
      if (token) {
        await loadAccountData();
        connectSocketWithToken(token, 0);
      } else if (!auth.currentUser) {
        clearAccountState();
      }
    });

    const unsubFirebase = onAuthStateChanged(auth, async (fbUser) => {
      setAuthReady(true);
      if (getSessionToken()) return;
      if (fbUser) {
        try {
          const token = await fbUser.getIdToken();
          await loadAccountData();
          connectSocketWithToken(token, 0);
        } catch {
          clearAccountState();
        }
      } else {
        clearAccountState();
      }
    });

    return () => {
      cancelled = true;
      unsubSession();
      unsubFirebase();
      closeSocket();
    };
  }, []);

  useEffect(() => {
    loadCatalog();
    loadRecommendations();
  }, [loadCatalog, loadRecommendations]);

  useEffect(() => {
    if (view === 'sell' && profile) {
      loadMyListings();
    }
  }, [view, profile, loadMyListings]);

  const openAuthModal = (mode: AuthModalMode = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleAuthSuccess = async () => {
    await loadAccountData();
  };

  const handleSignOut = async () => {
    await logOut();
    setView('home');
    showToast('Signed out.');
  };

  const requestUserLocation = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation is not supported in this browser.', true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setUserCoords({ lat, lng });
        setSortBy('nearest');
        if (profile) {
          try {
            const res = await authFetch('/api/me/location', {
              method: 'POST',
              body: JSON.stringify({
                latitude: lat,
                longitude: lng,
                approximateArea: profile.locationLabel || 'Shared Area',
                sharingEnabled: true,
              }),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || 'Could not save your location.', true);
              return;
            }
            await loadAccountData();
          } catch {
            showToast('Could not save your location.', true);
            return;
          }
        }
        showToast('Nearby distance filters updated using your location.');
      },
      () => showToast('Location permission denied. Showing Bengaluru sample area center.', true),
    );
  };

  const disableUserLocation = async () => {
    if (profile) {
      try {
        const res = await authFetch('/api/me/location', { method: 'DELETE' });
        if (!res.ok) {
          showToast('Could not disable location sharing.', true);
          return;
        }
        await loadAccountData();
      } catch {
        showToast('Could not disable location sharing.', true);
        return;
      }
    }
    setUserCoords(null);
    showToast('Location sharing disabled.');
  };

  const toggleWishlist = async (bookId: number) => {
    if (!profile) {
      showToast('Sign in to save books to your wishlist.', true);
      return;
    }
    const exists = wishlistItems.some((w) => w.id === bookId);
    try {
      if (exists) {
        const res = await authFetch(`/api/wishlist/${bookId}`, { method: 'DELETE' });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          showToast(data.error || 'Could not remove from wishlist.', true);
          return;
        }
        setWishlistItems((prev) => prev.filter((w) => w.id !== bookId));
        showToast('Removed from wishlist.');
      } else {
        const res = await authFetch('/api/wishlist', {
          method: 'POST',
          body: JSON.stringify({ bookId }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          showToast(data.error || 'Could not save to wishlist.', true);
          return;
        }
        const wlRes = await authFetch('/api/wishlist');
        if (wlRes.ok) {
          const wl = await wlRes.json();
          setWishlistItems(wl.items ?? []);
        }
        showToast('Saved to wishlist.');
      }
    } catch {
      showToast('Wishlist request failed. Please try again.', true);
    }
  };

  const addToCart = async (bookId: number, goCart = false) => {
    if (!profile) {
      showToast('Please sign in to add books to your cart.', true);
      return;
    }
    try {
      const res = await authFetch('/api/cart', {
        method: 'POST',
        body: JSON.stringify({ bookId, quantity: 1 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not add book.', true);
        return;
      }
      setCart(data);
      showToast('Added to cart.');
      if (goCart) {
        setActiveBookId(null);
        setView('cart');
      }
    } catch {
      showToast('Could not add book to cart. Please try again.', true);
    }
  };

  const startConversation = async (otherUserId: number, bookId?: number, exchangeId?: number) => {
    if (!profile) {
      showToast('Sign in to message other readers.', true);
      return;
    }
    try {
      const res = await authFetch('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ otherUserId, bookId, exchangeId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not start chat.', true);
        return;
      }
      setActiveBookId(null);
      setActiveConversationId(data.conversation.id);
      setView('messages');
    } catch {
      showToast('Could not start chat. Please try again.', true);
    }
  };

  const wishlistIds = new Set(wishlistItems.map((w) => w.id));
  const cartCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-[#171614]">
      {/* Top Bar Contract: strictly 3 zones, single-line controls */}
      <header className="sticky top-0 z-40 bg-[#FAF9F6]/95 backdrop-blur-sm border-b border-[#E6E3DC]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => setView('home')}
            className="font-display text-2xl font-semibold tracking-tight text-[#171614] whitespace-nowrap shrink-0"
          >
            NexSwap
          </button>

          {/* Zone 2: Primary nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5C5852]">
            {(
              [
                ['buy', 'Buy Books'],
                ['exchange', 'Exchange'],
                ['nearby', 'Nearby'],
                ['sell', 'Sell Books'],
                ['dashboard', 'Dashboard'],
              ] as Array<[AppView, string]>
            ).map(([target, label]) => (
              <button
                key={target}
                type="button"
                onClick={() => {
                  if (target === 'dashboard') setDashboardTab('exchanges');
                  setView(target);
                }}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  view === target
                    ? 'border-[#1B4332] text-[#171614]'
                    : 'border-transparent hover:text-[#171614]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Account / primary action */}
          <div className="flex items-center gap-3 shrink-0">
            {profile ? (
              <>
                <button
                  type="button"
                  onClick={() => setView('cart')}
                  aria-label="Shopping cart"
                  className="relative inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B4332] text-white hover:bg-[#143225] transition-colors whitespace-nowrap shrink-0"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  <span>Cart ({cartCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  aria-label="Toggle menu"
                  className="md:hidden p-2 text-[#171614]"
                >
                  {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  disabled={!authReady}
                  className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-white hover:bg-[#143225] transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  aria-label="Toggle menu"
                  className="md:hidden p-2 text-[#171614]"
                >
                  {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Mobile menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E6E3DC] bg-white px-4 py-3 flex flex-col gap-1">
            {(
              [
                ['home', 'Home'],
                ['buy', 'Buy Books'],
                ['exchange', 'Exchange Books'],
                ['nearby', 'Nearby Books'],
                ['sell', 'Sell Books'],
                ['wishlist', 'Wishlist'],
                ['cart', `Cart (${cartCount})`],
                ['messages', 'Messages'],
                ['dashboard', 'Dashboard'],
              ] as Array<[AppView, string]>
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setView(t);
                  setMobileMenuOpen(false);
                }}
                className="text-left py-2 text-sm text-[#171614]"
              >
                {label}
              </button>
            ))}
            {profile?.role === 'admin' && (
              <button
                type="button"
                onClick={() => {
                  setView('admin');
                  setMobileMenuOpen(false);
                }}
                className="text-left py-2 text-sm font-medium text-[#1B4332]"
              >
                Admin Console
              </button>
            )}
            {profile && (
              <button
                type="button"
                onClick={handleSignOut}
                className="text-left py-2 text-sm text-[#B91C1C]"
              >
                Sign Out
              </button>
            )}
          </div>
        )}
      </header>

      {/* Secondary slim utility bar when signed in */}
      {profile && (
        <div className="border-b border-[#E6E3DC] bg-white">
          <div className="max-w-7xl mx-auto px-4 md:px-8 py-2 flex flex-wrap items-center justify-between gap-4 text-xs text-[#5C5852]">
            <div className="flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={() => setView('wishlist')}
                className={`inline-flex items-center gap-1.5 hover:text-[#171614] ${view === 'wishlist' ? 'text-[#171614] font-medium' : ''}`}
              >
                <Heart className="h-3.5 w-3.5" />
                Wishlist ({wishlistItems.length})
              </button>
              <button
                type="button"
                onClick={() => setView('messages')}
                className={`inline-flex items-center gap-1.5 hover:text-[#171614] ${view === 'messages' ? 'text-[#171614] font-medium' : ''}`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Messages{unreadMessages > 0 ? ` (${unreadMessages})` : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDashboardTab('notifications');
                  setView('dashboard');
                }}
                className="inline-flex items-center gap-1.5 hover:text-[#171614]"
              >
                <Bell className="h-3.5 w-3.5" />
                Notifications{unreadNotifications > 0 ? ` (${unreadNotifications})` : ''}
              </button>
              {profile.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => setView('admin')}
                  className={`inline-flex items-center gap-1.5 text-[#1B4332] font-medium hover:underline ${view === 'admin' ? 'underline' : ''}`}
                >
                  <Shield className="h-3.5 w-3.5" />
                  Admin Dashboard
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 hover:text-[#B91C1C]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main content */}
      <main className="flex-1">
        {view === 'home' && (
          <>
            {/* Editorial Hero */}
            <section className="max-w-7xl mx-auto px-4 md:px-8 pt-10 pb-14 md:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
                <div className="lg:col-span-5 flex flex-col justify-center space-y-6">
                  <p className="text-xs tracking-wide text-[#5C5852]">
                    Smart Book Marketplace · Buy, Sell &amp; Exchange
                  </p>
                  <h1 className="font-display text-[clamp(2.5rem,4.4vw,3.75rem)] font-normal leading-[1.08] tracking-tight text-[#171614]">
                    Every good book deserves a second shelf.
                  </h1>
                  <p className="text-base text-[#5C5852] leading-relaxed max-w-md">
                    Discover textbooks, monographs, and literary fiction from readers in your neighborhood. Buy directly, trade book-for-book with agreed deadlines, and arrange handoffs in real time.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setView('buy')}
                      className="px-6 py-3 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225] transition-colors"
                    >
                      Explore Catalog
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('nearby')}
                      className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium border border-[#171614] text-[#171614] hover:bg-[#171614] hover:text-white transition-colors"
                    >
                      <MapPin className="h-4 w-4" />
                      Nearby Books
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 overflow-hidden border border-[#E6E3DC] bg-[#EFECE6]">
                  <img
                    src={HERO_IMAGE}
                    alt="Sunlit bookstore reading table with stacked hardcover books"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover min-h-[300px] lg:min-h-[440px]"
                  />
                </div>
              </div>
            </section>

            {/* Featured Books Available Near You */}
            <section className="max-w-7xl mx-auto px-4 md:px-8 py-12 border-t border-[#E6E3DC]">
              <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                <div>
                  <h2 className="font-display text-3xl text-[#171614]">
                    Books Available Near You
                  </h2>
                  <p className="text-sm text-[#5C5852] mt-1">
                    Verified listings open for purchase or direct exchange.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView('buy')}
                  className="text-sm font-medium text-[#1B4332] hover:underline"
                >
                  View all listings &rarr;
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {recommendations.nearbyBooks.slice(0, 4).map((b) => (
                  <BookCard
                    key={b.id}
                    book={b}
                    isWishlisted={wishlistIds.has(b.id)}
                    onSelect={(bk) => setActiveBookId(bk.id)}
                    onToggleWishlist={toggleWishlist}
                    onQuickAdd={(bk) => addToCart(bk.id)}
                  />
                ))}
              </div>
            </section>

            {/* People Exchanging Books Near You */}
            <section className="max-w-7xl mx-auto px-4 md:px-8 py-12 border-t border-[#E6E3DC]">
              <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                <div>
                  <h2 className="font-display text-3xl text-[#171614]">
                    People Exchanging Books Near You
                  </h2>
                  <p className="text-sm text-[#5C5852] mt-1">
                    Swap directly with automatic deadline reminders 3 days, 1 day, and day-of.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView('exchange')}
                  className="text-sm font-medium text-[#1B4332] hover:underline"
                >
                  Browse all exchanges &rarr;
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {recommendations.nearbyExchanges.slice(0, 3).map((b) => (
                  <BookCard
                    key={b.id}
                    book={b}
                    isWishlisted={wishlistIds.has(b.id)}
                    onSelect={(bk) => setActiveBookId(bk.id)}
                    onToggleWishlist={toggleWishlist}
                  />
                ))}
              </div>
            </section>
          </>
        )}

        {(view === 'buy' || view === 'exchange' || view === 'nearby') && (
          <section className="max-w-7xl mx-auto px-4 md:px-8 py-10">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E3DC] pb-6">
              <div>
                <h1 className="font-display text-3xl text-[#171614]">
                  {view === 'buy'
                    ? 'Buy Books'
                    : view === 'exchange'
                      ? 'Book Exchange'
                      : 'Nearby Books & Exchanges'}
                </h1>
                <p className="text-sm text-[#5C5852] mt-1">
                  {view === 'nearby'
                    ? 'Privacy-safe approximate locations within your selected radius.'
                    : 'Filter by title, author, category, condition, price, or distance.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={requestUserLocation}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#1B4332] text-[#1B4332] hover:bg-[#EDF4F0]"
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                  {userCoords ? 'Refresh My Location' : 'Use My Location'}
                </button>
                {view === 'nearby' && (
                  <div className="inline-flex border border-[#E6E3DC] bg-white">
                    <button
                      type="button"
                      onClick={() => setNearbyDisplayMode('map')}
                      className={`px-3.5 py-2 text-xs font-medium ${nearbyDisplayMode === 'map' ? 'bg-[#1B4332] text-white' : 'text-[#5C5852]'}`}
                    >
                      Map View
                    </button>
                    <button
                      type="button"
                      onClick={() => setNearbyDisplayMode('list')}
                      className={`px-3.5 py-2 text-xs font-medium ${nearbyDisplayMode === 'list' ? 'bg-[#1B4332] text-white' : 'text-[#5C5852]'}`}
                    >
                      List View
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="relative lg:col-span-2">
                <Search className="h-4 w-4 text-[#5C5852] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title, author, ISBN, or area..."
                  className="w-full bg-white border border-[#E6E3DC] pl-9 pr-3 py-2.5 text-sm"
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="bg-white border border-[#E6E3DC] px-3 py-2.5 text-sm"
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedCondition}
                onChange={(e) => setSelectedCondition(e.target.value)}
                className="bg-white border border-[#E6E3DC] px-3 py-2.5 text-sm"
              >
                <option value="">Any Condition</option>
                <option value="New">New</option>
                <option value="Like New">Like New</option>
                <option value="Good">Good</option>
                <option value="Fair">Fair</option>
              </select>

              {view === 'nearby' ? (
                <select
                  value={radiusKm ?? ''}
                  onChange={(e) => setRadiusKm(e.target.value ? Number(e.target.value) : null)}
                  className="bg-white border border-[#E6E3DC] px-3 py-2.5 text-sm"
                >
                  <option value="1">Within 1 km</option>
                  <option value="5">Within 5 km</option>
                  <option value="10">Within 10 km</option>
                  <option value="25">Within 25 km</option>
                  <option value="50">Within 50 km</option>
                </select>
              ) : (
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="bg-white border border-[#E6E3DC] px-3 py-2.5 text-sm"
                >
                  <option value="latest">Latest Listings</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="nearest">Nearest Distance</option>
                </select>
              )}
            </div>

            {view === 'nearby' && nearbyDisplayMode === 'map' && (
              <div className="mt-6">
                <NearbyMap
                  books={books}
                  center={userCoords ?? DEFAULT_MAP_CENTER}
                  radiusKm={radiusKm}
                  hasUserLocation={Boolean(userCoords)}
                  onSelectBook={(bk) => setActiveBookId(bk.id)}
                />
              </div>
            )}

            <div className="mt-8">
              {books.length === 0 ? (
                <div className="bg-white border border-[#E6E3DC] p-12 text-center text-sm text-[#5C5852]">
                  No books match your current filters. Try widening the radius or clearing search terms.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {books.map((b) => (
                    <BookCard
                      key={b.id}
                      book={b}
                      isWishlisted={wishlistIds.has(b.id)}
                      onSelect={(bk) => setActiveBookId(bk.id)}
                      onToggleWishlist={toggleWishlist}
                      onQuickAdd={view === 'exchange' ? undefined : (bk) => addToCart(bk.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {view === 'sell' && (
          <section className="max-w-4xl mx-auto px-4 md:px-8 py-10 space-y-8">
            {profile ? (
              <>
                {recentlyPublishedBook && (
                  <div className="bg-[#EDF4F0] border border-[#1B4332]/40 p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <CheckCircle2 className="h-5 w-5 text-[#1B4332] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#171614]">
                          Published &ldquo;{recentlyPublishedBook.title}&rdquo;
                        </p>
                        <p className="text-xs text-[#5C5852] mt-0.5">
                          Your listing is now live. You can view it below or add another book.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveBookId(recentlyPublishedBook.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#E6E3DC] text-[#171614] hover:border-[#1B4332]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecentlyPublishedBook(null)}
                        aria-label="Dismiss banner"
                        className="p-1.5 text-[#5C5852] hover:text-[#171614]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                <SellBookForm
                  categories={categories}
                  onSaved={(savedBook) => {
                    if (savedBook) {
                      setRecentlyPublishedBook(savedBook);
                    }
                    loadCatalog();
                    loadRecommendations();
                    loadMyListings();
                  }}
                  onToast={showToast}
                />

                {/* Seller's Active Listings */}
                <div className="space-y-4 pt-4 border-t border-[#E6E3DC]">
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <h3 className="font-display text-2xl text-[#171614]">
                        Your Active Listings ({myListings.length})
                      </h3>
                      <p className="text-xs text-[#5C5852] mt-0.5">
                        View the books you have published on NexSwap.
                      </p>
                    </div>
                  </div>

                  {myListings.length === 0 ? (
                    <div className="bg-white border border-[#E6E3DC] p-8 text-center text-sm text-[#5C5852]">
                      Books you publish above will appear here.
                    </div>
                  ) : (
                    <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                          <tr>
                            <th className="py-3 px-4 font-medium">Book</th>
                            <th className="py-3 px-4 font-medium">Mode</th>
                            <th className="py-3 px-4 font-medium text-right">Price</th>
                            <th className="py-3 px-4 font-medium text-right">Stock</th>
                            <th className="py-3 px-4 font-medium text-right">Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0EDE6]">
                          {myListings.map((b) => (
                            <tr key={b.id} className="hover:bg-[#FAF9F6]">
                              <td className="py-3 px-4">
                                <button
                                  type="button"
                                  onClick={() => setActiveBookId(b.id)}
                                  className="text-left hover:underline font-medium text-[#171614]"
                                >
                                  {b.title}
                                </button>
                                <p className="text-xs text-[#5C5852]">{b.author}</p>
                              </td>
                              <td className="py-3 px-4 text-xs capitalize">{b.listingType}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">
                                {b.listingType === 'exchange' ? 'Swap' : formatInr(b.priceInr)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">
                                {b.quantity}
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setActiveBookId(b.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs text-[#5C5852] hover:text-[#171614]"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  View
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="bg-white border border-[#E6E3DC] p-12 text-center space-y-4">
                <h2 className="font-display text-2xl text-[#171614]">
                  Sign in to list your books
                </h2>
                <p className="text-sm text-[#5C5852]">
                  Create listings for direct sale, book exchange, or both.
                </p>
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="px-6 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
                >
                  Sign In / Create Account
                </button>
              </div>
            )}
          </section>
        )}

        {view === 'wishlist' && (
          <section className="max-w-7xl mx-auto px-4 md:px-8 py-10">
            <h1 className="font-display text-3xl text-[#171614]">Saved Wishlist</h1>
            <p className="text-sm text-[#5C5852] mt-1">
              You receive alerts when wishlisted books change price or return in stock.
            </p>
            {wishlistItems.length === 0 ? (
              <div className="mt-8 bg-white border border-[#E6E3DC] p-12 text-center text-sm text-[#5C5852]">
                Your wishlist is empty. Save any book from the catalog to track it here.
              </div>
            ) : (
              <div className="mt-8 divide-y divide-[#E6E3DC] bg-white border border-[#E6E3DC]">
                {wishlistItems.map((w) => (
                  <div key={w.wishlistId} className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="font-display text-lg text-[#171614]">{w.title}</h3>
                      <p className="text-xs text-[#5C5852]">
                        {w.author} · {w.condition} · {w.locationLabel}
                      </p>
                      <p className="mt-1 font-mono text-sm tabular-nums text-[#171614]">
                        {w.listingType === 'exchange' ? 'Swap only' : formatInr(w.priceInr)}
                        {w.savedPriceInr !== w.priceInr && w.listingType !== 'exchange'
                          ? ` (saved at ${formatInr(w.savedPriceInr)})`
                          : ''}
                      </p>
                    </div>
                    <div className="flex gap-3">
                      {w.listingType !== 'exchange' && w.quantity > 0 && (
                        <button
                          type="button"
                          onClick={() => addToCart(w.id)}
                          className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-white"
                        >
                          Move to Cart
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleWishlist(w.id)}
                        className="px-4 py-2 text-xs border border-[#E6E3DC] text-[#5C5852] hover:text-[#B91C1C]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {view === 'cart' && (
          profile ? (
            <CartView
              cart={cart}
              config={config}
              profile={profile}
              onRefreshCart={refreshCart}
              onNavigateBuy={() => setView('buy')}
              onOrderComplete={() => {
                loadCatalog();
                loadRecommendations();
                loadAccountData();
                loadMyListings();
              }}
              onToast={showToast}
            />
          ) : (
            <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-4">
              <h2 className="font-display text-2xl">Sign in to view your cart</h2>
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="px-6 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
              >
                Sign In / Create Account
              </button>
            </div>
          )
        )}

        {view === 'messages' && (
          profile ? (
            <ChatView
              currentUserId={profile.id}
              initialConversationId={activeConversationId}
              incomingMessage={incomingChatMessage}
              onConversationsRead={() => setUnreadMessages(0)}
              onToast={showToast}
            />
          ) : (
            <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-4">
              <h2 className="font-display text-2xl">Sign in to open messages</h2>
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="px-6 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
              >
                Sign In / Create Account
              </button>
            </div>
          )
        )}

        {view === 'dashboard' && (
          profile ? (
            <DashboardView
              profile={profile}
              location={location}
              categories={categories}
              initialTab={dashboardTab}
              onProfileUpdated={loadAccountData}
              onChatPartner={(otherId, exId) => startConversation(otherId, undefined, exId)}
              onEnableLocation={requestUserLocation}
              onDisableLocation={disableUserLocation}
              onToast={showToast}
            />
          ) : (
            <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-4">
              <h2 className="font-display text-2xl">Sign in to access your dashboard</h2>
              <p className="text-sm text-[#5C5852]">
                Manage your listed books, purchase orders, sales, active exchange deadlines, and location settings.
              </p>
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="px-6 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
              >
                Sign In / Create Account
              </button>
            </div>
          )
        )}

        {view === 'admin' && profile?.role === 'admin' && (
          <AdminDashboard onToast={showToast} />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="mt-16 border-t border-[#E6E3DC] bg-white">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[#5C5852]">
          <p className="font-display text-base font-medium text-[#171614]">NexSwap</p>
          <p>Community book buying, selling, and deadline-tracked exchange marketplace.</p>
          <p>&copy; {new Date().getFullYear()} NexSwap</p>
        </div>
      </footer>

      {/* Modals */}
      {activeBookId !== null && (
        <BookDetailModal
          bookId={activeBookId}
          currentUserId={profile?.id ?? null}
          isWishlisted={wishlistIds.has(activeBookId)}
          onClose={() => setActiveBookId(null)}
          onToggleWishlist={toggleWishlist}
          onAddToCart={(id) => addToCart(id, false)}
          onBuyNow={(id) => addToCart(id, true)}
          onRequestExchange={(bk) => {
            if (!profile) {
              showToast('Please sign in to request an exchange.', true);
              return;
            }
            setActiveBookId(null);
            setExchangeTargetBook(bk);
          }}
          onChatSeller={(sellerId, bId) => startConversation(sellerId, bId)}
          onSelectBook={(id) => setActiveBookId(id)}
          onReviewsChanged={() => {
            loadCatalog();
            loadRecommendations();
          }}
          onToast={showToast}
        />
      )}

      {exchangeTargetBook && (
        <ExchangeModal
          targetBook={exchangeTargetBook}
          onClose={() => setExchangeTargetBook(null)}
          onSuccess={() => setView('dashboard')}
          onNavigateSell={() => setView('sell')}
          onToast={showToast}
        />
      )}

      {authModalOpen && (
        <AuthModal
          initialMode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={handleAuthSuccess}
          onToast={showToast}
        />
      )}

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 text-xs font-medium shadow-lg border ${
            toast.isError
              ? 'bg-[#B91C1C] text-white border-[#991B1B]'
              : 'bg-[#171614] text-white border-[#171614]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
