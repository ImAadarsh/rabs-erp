/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';

declare global {
  interface Window {
    google?: any;
    __initGmaps?: () => void;
  }
}

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';

export default function LiveDriversMap({ drivers }: { drivers: any[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!API_KEY) return;
    if (window.google?.maps) {
      setReady(true);
      return;
    }
    window.__initGmaps = () => setReady(true);
    if (!document.getElementById('gmap-script')) {
      const s = document.createElement('script');
      s.id = 'gmap-script';
      s.src = `https://maps.googleapis.com/maps/api/js?key=${API_KEY}&callback=__initGmaps`;
      s.async = true;
      document.head.appendChild(s);
    }
  }, []);

  useEffect(() => {
    if (!ready || !containerRef.current || !window.google) return;
    if (!mapRef.current) {
      const center = drivers[0] ? { lat: Number(drivers[0].latitude), lng: Number(drivers[0].longitude) } : { lat: 53.024, lng: -2.176 };
      mapRef.current = new window.google.maps.Map(containerRef.current, { center, zoom: drivers[0] ? 13 : 10 });
    }

    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];

    drivers.forEach((d) => {
      if (d.latitude == null || d.longitude == null) return;
      const marker = new window.google.maps.Marker({
        position: { lat: Number(d.latitude), lng: Number(d.longitude) },
        map: mapRef.current,
        title: d.name || `Driver #${d.driverId}`,
        animation: window.google.maps.Animation?.DROP
      });
      const info = new window.google.maps.InfoWindow({
        content: `<div style="font-family:sans-serif;font-size:13px"><strong>${d.name || `Driver #${d.driverId}`}</strong><br/>${Number(d.speed || 0).toFixed(0)} km/h<br/>${d.recordedAt ? new Date(d.recordedAt).toLocaleString() : ''}</div>`
      });
      marker.addListener('click', () => info.open(mapRef.current, marker));
      markersRef.current.push(marker);
    });
  }, [drivers, ready]);

  if (!API_KEY) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        <MapPin className="mx-auto mb-2 text-muted-foreground" />
        Set <code className="rounded bg-muted px-1">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> in the panels environment to see a live map.
        {drivers.length > 0 && (
          <div className="mt-4 space-y-1">
            {drivers.map((d) => (
              <a key={d.driverId} href={`https://www.google.com/maps?q=${d.latitude},${d.longitude}`} target="_blank" rel="noreferrer" className="block text-primary hover:underline">
                {d.name || `Driver #${d.driverId}`} → open in Google Maps
              </a>
            ))}
          </div>
        )}
      </div>
    );
  }

  return <div ref={containerRef} className="h-[420px] w-full overflow-hidden rounded-2xl border border-border" />;
}
