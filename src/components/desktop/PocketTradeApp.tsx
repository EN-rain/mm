import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

type PocketRoute = 'home' | 'search' | 'sell' | 'messages' | 'profile' | 'detail';

interface PhoneListing {
  id: number;
  brand: string;
  model: string;
  storage: string;
  batteryHealth: number;
  price: number;
  condition: 'like_new' | 'excellent' | 'good' | 'fair';
  location: string;
  seller: string;
  description: string;
  colorHex: string;
  imageUrl?: string;
  status: 'active' | 'sold';
  isFavourite: boolean;
}

interface ChatThread {
  id: number;
  seller: string;
  listingTitle: string;
  price: number;
  messages: { sender: 'me' | 'them'; text: string; time: string }[];
}

const INITIAL_LISTINGS: PhoneListing[] = [
  {
    id: 1,
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    storage: '256GB · Natural Titanium',
    batteryHealth: 96,
    price: 785,
    condition: 'like_new',
    location: 'Quezon City',
    seller: 'Mikaela R.',
    description:
      'Factory unlocked, original box and braided USB-C cable included. Screen protector installed since day one with zero scratches.',
    colorHex: '#9c968b',
    imageUrl: '/assets/pockettrade/iphone-15-pro.webp',
    status: 'active',
    isFavourite: true,
  },
  {
    id: 2,
    brand: 'Samsung',
    model: 'Galaxy S24 Ultra',
    storage: '512GB · Titanium Gray',
    batteryHealth: 94,
    price: 840,
    condition: 'excellent',
    location: 'Makati',
    seller: 'Daniel K.',
    description:
      'Complete with S-Pen and Spigen rugged case. Clean AMOLED display, no burn-in, dual SIM unlocked.',
    colorHex: '#636873',
    imageUrl: '/assets/pockettrade/galaxy-s24-ultra.webp',
    status: 'active',
    isFavourite: false,
  },
  {
    id: 3,
    brand: 'Google',
    model: 'Pixel 8 Pro',
    storage: '128GB · Obsidian',
    batteryHealth: 92,
    price: 510,
    condition: 'excellent',
    location: 'Pasig',
    seller: 'Kenji T.',
    description:
      'Great camera flagship on latest Android release. Minor micro-wear on aluminum visor, glass is spotless.',
    colorHex: '#2c3038',
    imageUrl: '/assets/pockettrade/pixel-8-pro.webp',
    status: 'active',
    isFavourite: false,
  },
  {
    id: 4,
    brand: 'Apple',
    model: 'iPhone 13 Mini',
    storage: '128GB · Midnight',
    batteryHealth: 87,
    price: 285,
    condition: 'good',
    location: 'Mandaluyong',
    seller: 'Hana L.',
    description:
      'Compact daily driver, Face ID and True Tone working cleanly. Comes with two MagSafe silicone cases.',
    colorHex: '#1f2633',
    imageUrl: '/assets/pockettrade/iphone-13-mini.webp',
    status: 'active',
    isFavourite: false,
  },
  {
    id: 5,
    brand: 'Xiaomi',
    model: '14T Pro',
    storage: '256GB · Titan Blue',
    batteryHealth: 98,
    price: 420,
    condition: 'like_new',
    location: 'Taguig BGC',
    seller: 'Paolo V.',
    description:
      'Leica optics, 120W HyperCharge brick included in box. Barely used as a secondary camera device.',
    colorHex: '#3f536e',
    imageUrl: '/assets/pockettrade/xiaomi-14t-pro.webp',
    status: 'active',
    isFavourite: false,
  },
  {
    id: 6,
    brand: 'OnePlus',
    model: '12R',
    storage: '256GB · Cool Blue',
    batteryHealth: 95,
    price: 360,
    condition: 'excellent',
    location: 'Cebu City',
    seller: 'Rico M.',
    description:
      'Snapdragon 8 Gen 2, 100W SuperVOOC charger included. Smooth 120Hz LTPO screen and huge 5500mAh battery.',
    colorHex: '#6d90ab',
    imageUrl: '/assets/pockettrade/oneplus-12r.svg',
    status: 'active',
    isFavourite: false,
  },
];

const INITIAL_THREADS: ChatThread[] = [
  {
    id: 1,
    seller: 'Mikaela R.',
    listingTitle: 'Apple iPhone 15 Pro',
    price: 785,
    messages: [
      { sender: 'me', text: 'Hi! Is the iPhone 15 Pro still available for meetup?', time: '10:14 AM' },
      {
        sender: 'them',
        text: 'Yes, still available! Battery health is 96% and box is complete.',
        time: '10:16 AM',
      },
    ],
  },
  {
    id: 2,
    seller: 'Daniel K.',
    listingTitle: 'Samsung Galaxy S24 Ultra',
    price: 840,
    messages: [
      { sender: 'them', text: 'Let me know if you want extra photos of the S-Pen and display.', time: 'Yesterday' },
    ],
  },
];

const CONDITION_BADGES: Record<PhoneListing['condition'], { label: string; cls: string }> = {
  like_new: { label: 'Like New', cls: 'bg-[#DCEFEB] text-[#0B6B61]' },
  excellent: { label: 'Excellent', cls: 'bg-[#DCEFEB] text-[#0B6B61]' },
  good: { label: 'Good', cls: 'bg-[#E6EEF9] text-[#1F5FBF]' },
  fair: { label: 'Fair', cls: 'bg-[#FFF4DB] text-[#B45309]' },
};

function PhoneDeviceArt({ colorHex, brand }: { colorHex: string; brand: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#E8EFEC] p-3">
      <div
        className="relative flex h-24 w-12 flex-col items-center justify-between rounded-[11px] border-2 border-black/15 p-1.5 shadow-md"
        style={{ backgroundColor: colorHex }}
      >
        <div className="flex w-full items-start justify-between">
          <div className="grid grid-cols-2 gap-0.5 rounded-[5px] bg-black/25 p-1">
            <span className="h-2 w-2 rounded-full bg-neutral-900 ring-1 ring-white/25" />
            <span className="h-2 w-2 rounded-full bg-neutral-900 ring-1 ring-white/25" />
            <span className="h-2 w-2 rounded-full bg-neutral-900 ring-1 ring-white/25" />
            <span className="h-1.5 w-1.5 self-center justify-self-center rounded-full bg-amber-100/80" />
          </div>
        </div>
        <span className="text-[7px] font-bold tracking-wider text-white/75 uppercase">{brand}</span>
      </div>
    </div>
  );
}

function LazyListingImage({
  src,
  alt,
  colorHex,
  brand,
  scrollRoot,
  eager = false,
}: {
  src?: string;
  alt: string;
  colorHex: string;
  brand: string;
  scrollRoot: HTMLElement | null;
  eager?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(Boolean(eager && src));
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setIsLoaded(false);
    setHasError(false);
    setShouldLoad(Boolean(eager && src));
  }, [src, eager]);

  useEffect(() => {
    if (!src || eager || shouldLoad) return;

    const el = containerRef.current;
    if (!el) return;

    if (typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.intersectionRatio > 0) {
            setShouldLoad(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        root: scrollRoot,
        rootMargin: '40px 0px',
        threshold: 0.01,
      },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [src, scrollRoot, eager, shouldLoad]);

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#E8EFEC]">
      {(!src || !isLoaded || hasError) && (
        <div className="absolute inset-0">
          <PhoneDeviceArt colorHex={colorHex} brand={brand} />
          {src && shouldLoad && !isLoaded && !hasError && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 animate-pulse bg-white/25"
            />
          )}
        </div>
      )}

      {src && shouldLoad && !hasError && (
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => setIsLoaded(true)}
          onError={() => setHasError(true)}
          className={`h-full w-full object-cover object-center transition-opacity duration-300 group-hover:scale-[1.03] ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}

export function PocketTradeApp() {
  const [dark, setDark] = useState(false);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const [route, setRoute] = useState<PocketRoute>('home');
  const [listings, setListings] = useState<PhoneListing[]>(INITIAL_LISTINGS);
  const [selectedId, setSelectedId] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [brandFilter, setBrandFilter] = useState('All');
  const [maxPrice, setMaxPrice] = useState<number>(1200);
  const [threads, setThreads] = useState<ChatThread[]>(INITIAL_THREADS);
  const [activeThreadId, setActiveThreadId] = useState<number>(1);
  const [chatDraft, setChatDraft] = useState('');

  // Sell form state
  const [newBrand, setNewBrand] = useState('Apple');
  const [newModel, setNewModel] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newStorage, setNewStorage] = useState('256GB');
  const [newCondition, setNewCondition] = useState<PhoneListing['condition']>('like_new');
  const [newLocation, setNewLocation] = useState('Metro Manila');
  const [newDesc, setNewDesc] = useState('');
  const [sellToast, setSellToast] = useState('');

  const toggleFav = (id: number) => {
    setListings((prev) =>
      prev.map((item) => (item.id === id ? { ...item, isFavourite: !item.isFavourite } : item)),
    );
  };

  const filteredListings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return listings.filter((item) => {
      if (brandFilter !== 'All' && item.brand !== brandFilter) return false;
      if (item.price > maxPrice) return false;
      if (!q) return true;
      if (q === 'under $300') return item.price <= 300;
      return `${item.brand} ${item.model} ${item.storage} ${item.location} ${item.condition}`
        .toLowerCase()
        .includes(q);
    });
  }, [listings, searchQuery, brandFilter, maxPrice]);

  const selectedListing = listings.find((l) => l.id === selectedId) ?? listings[0];
  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];

  const handleOpenChatForListing = (listing: PhoneListing) => {
    const existing = threads.find((t) => t.listingTitle === `${listing.brand} ${listing.model}`);
    if (existing) {
      setActiveThreadId(existing.id);
    } else {
      const nextId = Math.max(0, ...threads.map((t) => t.id)) + 1;
      setThreads((prev) => [
        {
          id: nextId,
          seller: listing.seller,
          listingTitle: `${listing.brand} ${listing.model}`,
          price: listing.price,
          messages: [
            {
              sender: 'them',
              text: `Hi! Thanks for checking out my ${listing.brand} ${listing.model}. Feel free to ask anything.`,
              time: 'Just now',
            },
          ],
        },
        ...prev,
      ]);
      setActiveThreadId(nextId);
    }
    setRoute('messages');
  };

  const handleSendMessage = (e: FormEvent) => {
    e.preventDefault();
    const text = chatDraft.trim();
    if (!text || !activeThread) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              messages: [...t.messages, { sender: 'me', text, time: 'Just now' }],
            }
          : t,
      ),
    );
    setChatDraft('');
  };

  const handlePublishListing = (e: FormEvent) => {
    e.preventDefault();
    const priceNum = Math.max(50, Number(newPrice) || 350);
    const created: PhoneListing = {
      id: Date.now(),
      brand: newBrand,
      model: newModel.trim() || 'Galaxy S23',
      storage: newStorage.trim() || '256GB',
      batteryHealth: 95,
      price: priceNum,
      condition: newCondition,
      location: newLocation.trim() || 'Metro Manila',
      seller: 'Demo Buyer',
      description:
        newDesc.trim() || 'Clean pre-loved unit listed directly from PocketTrade web.',
      colorHex: '#0B6B61',
      status: 'active',
      isFavourite: false,
    };
    setListings((prev) => [created, ...prev]);
    setNewModel('');
    setNewPrice('');
    setNewDesc('');
    setSellToast('Listing published to marketplace.');
    setSelectedId(created.id);
    setRoute('detail');
  };

  const bgMain = dark ? 'bg-[#0d1615] text-[#eef5f3]' : 'bg-[#F5F7F6] text-[#10201D]';
  const cardBg = dark
    ? 'bg-[#13211f] border-[#213834] text-[#eef5f3]'
    : 'bg-white border-[#DCE5E2] text-[#10201D]';
  const mutedText = dark ? 'text-[#8aa7a0]' : 'text-[#607873]';

  return (
    <div className={`flex h-full w-full flex-col overflow-hidden ${bgMain}`}>
      {/* Authentic PocketTrade Desktop Header */}
      <header
        className={`flex shrink-0 items-center gap-4 border-b px-4 py-2.5 ${
          dark ? 'border-[#213834] bg-[#101c1b]' : 'border-[#DCE5E2] bg-white/95'
        }`}
      >
        <button
          type="button"
          onClick={() => setRoute('home')}
          className="cursor-pointer text-base font-bold tracking-tight text-[#0B6B61] hover:text-[#08544B]"
        >
          PocketTrade
        </button>

        <nav className="flex items-center gap-1">
          {(
            [
              ['home', 'Home'],
              ['search', 'Search'],
              ['messages', 'Messages'],
              ['profile', 'Profile'],
            ] as const
          ).map(([r, label]) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoute(r)}
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                route === r
                  ? 'bg-[#DCEFEB] font-semibold text-[#0B6B61]'
                  : `${mutedText} hover:bg-[#E8EFEC]/60 hover:text-[#10201D]`
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex-1" />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className={`cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium ${
              dark
                ? 'border-[#27403c] bg-[#172826] text-[#cfe3de]'
                : 'border-[#DCE5E2] bg-[#F5F7F6] text-[#375751]'
            }`}
          >
            {dark ? 'Light' : 'Dark'}
          </button>
          <button
            type="button"
            onClick={() => {
              setSellToast('');
              setRoute('sell');
            }}
            className="cursor-pointer rounded-lg bg-[#0B6B61] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#08544B]"
          >
            + List an item
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div ref={setScrollRoot} className="flex-1 overflow-y-auto">
        {route === 'home' && (
          <div>
            {/* Hero Section matching Home.tsx */}
            <section
              className={`border-b px-5 py-6 ${
                dark ? 'border-[#213834] bg-[#101f1d]' : 'border-[#DCE5E2] bg-[#EEF5F3]'
              }`}
            >
              <div className="max-w-xl">
                <h1 className="text-2xl leading-tight font-bold">
                  Buy &amp; sell phones
                  <br />
                  <span className="text-[#0B6B61]">in your pocket</span>
                </h1>
                <p className={`mt-1.5 mb-4 text-xs ${mutedText}`}>
                  Discover great deals on pre-loved smartphones near you.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setRoute('search');
                  }}
                  className={`flex items-center overflow-hidden rounded-xl border shadow-sm ${cardBg}`}
                >
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by brand, model, or keyword..."
                    className="min-w-0 flex-1 bg-transparent px-3.5 py-2 text-xs outline-none"
                  />
                  <button
                    type="submit"
                    className="m-1 cursor-pointer rounded-lg bg-[#0B6B61] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#08544B]"
                  >
                    Search
                  </button>
                </form>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {['iPhone 15', 'Samsung S24', 'Pixel 8', 'Under $300'].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => {
                        setSearchQuery(q);
                        setRoute('search');
                      }}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition-colors hover:border-[#0B6B61] hover:text-[#0B6B61] ${cardBg}`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Latest Listings Grid */}
            <section className="p-5">
              <div className="mb-3.5 flex items-center justify-between">
                <h2 className="text-base font-bold">Latest listings</h2>
                <span className={`text-xs ${mutedText}`}>{listings.length} items</span>
              </div>

              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
                {listings.map((item) => {
                  const badge = CONDITION_BADGES[item.condition];
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        setSelectedId(item.id);
                        setRoute('detail');
                      }}
                      className={`group cursor-pointer overflow-hidden rounded-xl border transition-shadow hover:shadow-md ${cardBg}`}
                    >
                      <div className="relative aspect-[4/3] overflow-hidden">
                        <LazyListingImage
                          src={item.imageUrl}
                          alt={`${item.brand} ${item.model}`}
                          colorHex={item.colorHex}
                          brand={item.brand}
                          scrollRoot={scrollRoot}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFav(item.id);
                          }}
                          className="absolute top-2 right-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/90 text-xs shadow-sm"
                          aria-label="Toggle favorite"
                        >
                          <span className={item.isFavourite ? 'text-[#B42318]' : 'text-neutral-400'}>
                            {item.isFavourite ? '♥' : '♡'}
                          </span>
                        </button>
                      </div>
                      <div className="space-y-1.5 p-3">
                        <p className="truncate text-xs font-semibold">
                          {item.brand} {item.model}
                        </p>
                        <p className="text-sm font-bold text-[#0B6B61]">
                          ${item.price.toLocaleString()}
                        </p>
                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <span className={`truncate text-[10px] ${mutedText}`}>
                            {item.location}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {route === 'search' && (
          <section className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter brand, model, or location..."
                className={`min-w-[180px] flex-1 rounded-xl border px-3 py-2 text-xs outline-none ${cardBg}`}
              />
              <select
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                className={`rounded-xl border px-3 py-2 text-xs outline-none ${cardBg}`}
              >
                {['All', 'Apple', 'Samsung', 'Google', 'Xiaomi', 'OnePlus'].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <label className={`flex items-center gap-2 text-xs ${mutedText}`}>
                Max ${maxPrice}
                <input
                  type="range"
                  min={250}
                  max={1200}
                  step={50}
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(Number(e.target.value))}
                  className="w-24 accent-[#0B6B61]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
              {filteredListings.map((item) => {
                const badge = CONDITION_BADGES[item.condition];
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      setSelectedId(item.id);
                      setRoute('detail');
                    }}
                    className={`cursor-pointer overflow-hidden rounded-xl border transition-shadow hover:shadow-md ${cardBg}`}
                  >
                    <div className="aspect-[4/3] overflow-hidden">
                      <LazyListingImage
                        src={item.imageUrl}
                        alt={`${item.brand} ${item.model}`}
                        colorHex={item.colorHex}
                        brand={item.brand}
                        scrollRoot={scrollRoot}
                      />
                    </div>
                    <div className="space-y-1 p-3">
                      <p className="truncate text-xs font-semibold">
                        {item.brand} {item.model}
                      </p>
                      <p className="text-sm font-bold text-[#0B6B61]">${item.price}</p>
                      <span className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            {filteredListings.length === 0 && (
              <p className={`py-10 text-center text-xs ${mutedText}`}>
                No phones match your current filters.
              </p>
            )}
          </section>
        )}

        {route === 'detail' && selectedListing && (
          <section className="space-y-4 p-5">
            <button
              type="button"
              onClick={() => setRoute('home')}
              className="cursor-pointer text-xs font-medium text-[#0B6B61] hover:underline"
            >
              ← Back to listings
            </button>
            {sellToast && (
              <div className="rounded-lg bg-[#E7F8EE] px-3 py-2 text-xs font-medium text-[#16A34A]">
                {sellToast}
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="aspect-[4/3] overflow-hidden rounded-xl border border-[#DCE5E2]">
                <LazyListingImage
                  src={selectedListing.imageUrl}
                  alt={`${selectedListing.brand} ${selectedListing.model}`}
                  colorHex={selectedListing.colorHex}
                  brand={selectedListing.brand}
                  scrollRoot={scrollRoot}
                  eager
                />
              </div>
              <div className="flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-lg font-bold">
                      {selectedListing.brand} {selectedListing.model}
                    </h2>
                    <button
                      type="button"
                      onClick={() => toggleFav(selectedListing.id)}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs ${cardBg}`}
                    >
                      {selectedListing.isFavourite ? '♥ Saved' : '♡ Save'}
                    </button>
                  </div>
                  <p className="text-2xl font-bold text-[#0B6B61]">
                    ${selectedListing.price.toLocaleString()}
                  </p>
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className={`rounded-md px-2 py-0.5 font-semibold ${CONDITION_BADGES[selectedListing.condition].cls}`}>
                      {CONDITION_BADGES[selectedListing.condition].label}
                    </span>
                    <span className={`rounded-md border px-2 py-0.5 ${cardBg}`}>
                      {selectedListing.storage}
                    </span>
                    <span className={`rounded-md border px-2 py-0.5 ${cardBg}`}>
                      Battery {selectedListing.batteryHealth}%
                    </span>
                  </div>
                  <p className={`text-xs leading-relaxed ${mutedText}`}>
                    {selectedListing.description}
                  </p>
                  <p className={`text-[11px] ${mutedText}`}>
                    Seller: <strong className="text-current">{selectedListing.seller}</strong> ·{' '}
                    {selectedListing.location}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenChatForListing(selectedListing)}
                  className="w-full cursor-pointer rounded-xl bg-[#0B6B61] py-2.5 text-xs font-semibold text-white hover:bg-[#08544B]"
                >
                  Message Seller
                </button>
              </div>
            </div>
          </section>
        )}

        {route === 'sell' && (
          <section className="mx-auto max-w-md p-5">
            <h2 className="mb-1 text-base font-bold">List a phone for sale</h2>
            <p className={`mb-4 text-xs ${mutedText}`}>
              Publish directly to the PocketTrade feed.
            </p>
            <form onSubmit={handlePublishListing} className={`space-y-3 rounded-xl border p-4 ${cardBg}`}>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium">Brand</label>
                  <select
                    value={newBrand}
                    onChange={(e) => setNewBrand(e.target.value)}
                    className={`w-full rounded-lg border px-2.5 py-2 text-xs outline-none ${cardBg}`}
                  >
                    {['Apple', 'Samsung', 'Google', 'Xiaomi', 'OnePlus'].map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">Model</label>
                  <input
                    type="text"
                    required
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                    placeholder="e.g. iPhone 14 Pro"
                    className={`w-full rounded-lg border px-2.5 py-2 text-xs outline-none ${cardBg}`}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium">Price ($)</label>
                  <input
                    type="number"
                    required
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    placeholder="490"
                    className={`w-full rounded-lg border px-2.5 py-2 text-xs outline-none ${cardBg}`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">Storage</label>
                  <input
                    type="text"
                    value={newStorage}
                    onChange={(e) => setNewStorage(e.target.value)}
                    className={`w-full rounded-lg border px-2.5 py-2 text-xs outline-none ${cardBg}`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">Condition</label>
                  <select
                    value={newCondition}
                    onChange={(e) => setNewCondition(e.target.value as PhoneListing['condition'])}
                    className={`w-full rounded-lg border px-2.5 py-2 text-xs outline-none ${cardBg}`}
                  >
                    <option value="like_new">Like New</option>
                    <option value="excellent">Excellent</option>
                    <option value="good">Good</option>
                    <option value="fair">Fair</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">Location</label>
                <input
                  type="text"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  className={`w-full rounded-lg border px-2.5 py-2 text-xs outline-none ${cardBg}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">Description</label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Battery health, accessories included, cosmetic condition..."
                  className={`w-full rounded-lg border px-2.5 py-2 text-xs outline-none ${cardBg}`}
                />
              </div>
              <button
                type="submit"
                className="w-full cursor-pointer rounded-xl bg-[#0B6B61] py-2.5 text-xs font-semibold text-white hover:bg-[#08544B]"
              >
                Publish Listing
              </button>
            </form>
          </section>
        )}

        {route === 'messages' && (
          <div className="grid h-full min-h-[340px] grid-cols-[190px_1fr]">
            <aside className={`border-r p-2.5 ${dark ? 'border-[#213834]' : 'border-[#DCE5E2]'}`}>
              <p className={`mb-2 px-2 text-[11px] font-semibold uppercase ${mutedText}`}>
                Inbox
              </p>
              <div className="space-y-1">
                {threads.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveThreadId(t.id)}
                    className={`w-full cursor-pointer rounded-lg p-2 text-left transition-colors ${
                      t.id === activeThread?.id
                        ? 'bg-[#DCEFEB] text-[#10201D]'
                        : 'hover:bg-[#E8EFEC]/50'
                    }`}
                  >
                    <p className="truncate text-xs font-semibold">{t.seller}</p>
                    <p className="truncate text-[10px] opacity-75">{t.listingTitle}</p>
                  </button>
                ))}
              </div>
            </aside>

            <div className="flex flex-col">
              {activeThread && (
                <>
                  <div className={`border-b px-4 py-2.5 ${dark ? 'border-[#213834]' : 'border-[#DCE5E2]'}`}>
                    <p className="text-xs font-bold">{activeThread.seller}</p>
                    <p className={`text-[11px] ${mutedText}`}>
                      {activeThread.listingTitle} · ${activeThread.price}
                    </p>
                  </div>
                  <div className="flex-1 space-y-2 overflow-y-auto p-4">
                    {activeThread.messages.map((m, idx) => (
                      <div
                        key={idx}
                        className={`flex ${m.sender === 'me' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-xl px-3 py-2 text-xs ${
                            m.sender === 'me'
                              ? 'bg-[#0B6B61] text-white'
                              : `border ${cardBg}`
                          }`}
                        >
                          <p>{m.text}</p>
                          <span className="mt-0.5 block text-[9px] opacity-70">{m.time}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <form
                    onSubmit={handleSendMessage}
                    className={`flex gap-2 border-t p-3 ${dark ? 'border-[#213834]' : 'border-[#DCE5E2]'}`}
                  >
                    <input
                      type="text"
                      value={chatDraft}
                      onChange={(e) => setChatDraft(e.target.value)}
                      placeholder="Write a message..."
                      className={`flex-1 rounded-lg border px-3 py-1.5 text-xs outline-none ${cardBg}`}
                    />
                    <button
                      type="submit"
                      className="cursor-pointer rounded-lg bg-[#0B6B61] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#08544B]"
                    >
                      Send
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        )}

        {route === 'profile' && (
          <section className="space-y-4 p-5">
            <div className={`flex items-center justify-between rounded-xl border p-4 ${cardBg}`}>
              <div>
                <h2 className="text-sm font-bold">Demo Account</h2>
                <p className={`text-xs ${mutedText}`}>demo@pockettrade.app · Verified Member</p>
              </div>
              <span className="rounded-full bg-[#DCEFEB] px-3 py-1 text-[11px] font-semibold text-[#0B6B61]">
                {listings.filter((l) => l.isFavourite).length} Saved
              </span>
            </div>

            <div>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-[#0B6B61]">
                Saved Favorites
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {listings
                  .filter((l) => l.isFavourite)
                  .map((item) => (
                    <div
                      key={item.id}
                      onClick={() => {
                        setSelectedId(item.id);
                        setRoute('detail');
                      }}
                      className={`cursor-pointer rounded-xl border p-3 ${cardBg}`}
                    >
                      <p className="truncate text-xs font-semibold">
                        {item.brand} {item.model}
                      </p>
                      <p className="text-sm font-bold text-[#0B6B61]">${item.price}</p>
                    </div>
                  ))}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
