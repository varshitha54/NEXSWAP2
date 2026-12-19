import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { BookItem } from '../types';
import { formatInr } from '../types';

interface NearbyMapProps {
  books: BookItem[];
  center: { lat: number; lng: number };
  radiusKm: number | null;
  hasUserLocation: boolean;
  onSelectBook: (book: BookItem) => void;
}

export function NearbyMap({
  books,
  center,
  radiusKm,
  hasUserLocation,
  onSelectBook,
}: NearbyMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 12,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    map.setView([center.lat, center.lng], radiusKm && radiusKm <= 5 ? 13 : radiusKm && radiusKm <= 10 ? 12 : 11, {
      animate: true,
    });

    // Draw radius ring
    if (radiusKm && radiusKm > 0) {
      L.circle([center.lat, center.lng], {
        radius: radiusKm * 1000,
        color: '#1B4332',
        weight: 1.5,
        fillColor: '#1B4332',
        fillOpacity: 0.06,
      }).addTo(group);
    }

    // Center marker
    const userIcon = L.divIcon({
      className: 'nexswap-user-pin',
      html: `<div style="width:14px;height:14px;border-radius:9999px;background:#1B4332;border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    });
    L.marker([center.lat, center.lng], { icon: userIcon })
      .bindPopup(
        `<div style="font-size:12px;padding:4px 2px;"><strong>${hasUserLocation ? 'Your location' : 'Area center'}</strong><br/><span style="color:#5C5852;">Approximate search center</span></div>`,
      )
      .addTo(group);

    // Book pins (using approximate coordinates returned by server)
    books.forEach((book) => {
      if (book.latitude === null || book.longitude === null) return;
      const isSwapOnly = book.listingType === 'exchange';
      const label = isSwapOnly ? 'Swap' : formatInr(book.priceInr);
      const pin = L.divIcon({
        className: 'nexswap-book-pin',
        html: `<div style="background:${isSwapOnly ? '#2C3E50' : '#FFFFFF'};color:${isSwapOnly ? '#FFFFFF' : '#171614'};border:1px solid ${isSwapOnly ? '#2C3E50' : '#1B4332'};padding:3px 8px;border-radius:4px;font-family:IBM Plex Mono,monospace;font-size:11px;font-weight:600;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.12);">${label}</div>`,
        iconAnchor: [24, 14],
      });

      const marker = L.marker([book.latitude, book.longitude], { icon: pin }).addTo(group);
      const popupEl = document.createElement('div');
      popupEl.style.minWidth = '180px';
      popupEl.style.padding = '4px 2px';

      const titleEl = document.createElement('div');
      titleEl.style.fontWeight = '600';
      titleEl.style.fontSize = '13px';
      titleEl.style.color = '#171614';
      titleEl.textContent = book.title;

      const metaEl = document.createElement('div');
      metaEl.style.fontSize = '11px';
      metaEl.style.color = '#5C5852';
      metaEl.style.marginTop = '2px';
      metaEl.textContent = `${book.locationLabel}${book.distanceKm !== null && book.distanceKm !== undefined ? ` · ${book.distanceKm} km` : ''}`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'View listing';
      btn.style.marginTop = '8px';
      btn.style.padding = '5px 10px';
      btn.style.fontSize = '11px';
      btn.style.fontWeight = '500';
      btn.style.background = '#1B4332';
      btn.style.color = '#FFFFFF';
      btn.style.border = 'none';
      btn.style.cursor = 'pointer';
      btn.onclick = () => onSelectBook(book);

      popupEl.appendChild(titleEl);
      popupEl.appendChild(metaEl);
      popupEl.appendChild(btn);
      marker.bindPopup(popupEl);
    });
  }, [books, center, radiusKm, hasUserLocation, onSelectBook]);

  return (
    <div
      ref={containerRef}
      className="h-[460px] w-full border border-[#E6E3DC]"
      aria-label="Interactive nearby books map"
    />
  );
}
