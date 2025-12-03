import * as Location from 'expo-location';
import { Calendar, MapPin, MessageCircle, Navigation, RefreshCw, Search, Shield, User, Users } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Alert, AppState, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { WebView } from 'react-native-webview'; // Ez jeleníti meg a térképet

// --- HTML KÓD A TÉRKÉPHEZ (Leaflet + OpenStreetMap) ---
// Ez fut a WebView belsejében, API kulcs nélkül
const getMapHtml = (lat, lng) => `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    body { margin: 0; padding: 0; background-color: #0f172a; }
    #map { width: 100vw; height: 100vh; }
    .custom-icon {
      background: linear-gradient(135deg, #f97316, #dc2626);
      border: 2px solid white;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 6px rgba(0,0,0,0.3);
      color: white;
      font-size: 16px;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    // Térkép inicializálása
    const map = L.map('map', { zoomControl: false }).setView([${lat}, ${lng}], 15);

    // Sötét módú csempék (CartoDB Dark Matter)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 20
    }).addTo(map);

    // Marker tárolók
    let markers = [];
    let userMarker = null;

    // Saját pozíció marker (Kék)
    const userIcon = L.divIcon({
      className: '',
      html: '<div style="width:16px;height:16px;background:#3b82f6;border:2px solid white;border-radius:50%;box-shadow:0 0 10px #3b82f6;"></div>',
      iconSize: [16, 16]
    });
    userMarker = L.marker([${lat}, ${lng}], { icon: userIcon }).addTo(map);

    // Overpass API lekérdezés (Kocsmák)
    function searchPlaces() {
      const center = map.getCenter();
      const query = \`
        [out:json][timeout:25];
        (
          node["amenity"~"bar|pub|nightclub"](around:1500,\${center.lat},\${center.lng});
          way["amenity"~"bar|pub|nightclub"](around:1500,\${center.lat},\${center.lng});
        );
        out center;
      \`;

      fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(query))
        .then(res => res.json())
        .then(data => {
          // remove previous result markers
          markers.forEach(m => map.removeLayer(m));
          markers = [];

          data.elements.forEach(el => {
            const lat = el.lat || el.center.lat;
            const lon = el.lon || el.center.lon;
            const name = el.tags.name || "Hely";
            const openingHours = el.tags.opening_hours || "";
            
            // Nyitvatartás ellenőrzése
            const isOpen = checkIfOpen(openingHours);
            const color = isOpen ? '#fbbf24' : '#ef4444'; // sárga: nyitva, piros: zárva
            
            const beerIcon = L.divIcon({
              className: 'custom-icon',
              html: '<div style="width:32px;height:32px;background:' + color + ';border:2px solid white;border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 6px rgba(0,0,0,0.3);font-size:16px;">🍺</div>', 
              iconSize: [32, 32],
              iconAnchor: [16, 32]
            });

            const statusText = isOpen ? '✓ Nyitva' : '✗ Zárva';
            const m = L.marker([lat, lon], { icon: beerIcon })
             .addTo(map)
             .bindPopup('<b style="color:#f97316">' + name + '</b><br><b style="color:' + color + '">' + statusText + '</b><br>' + (openingHours || "Nyitvatartás nem elérhető"));

            markers.push(m);
          });
          
          // Üzenet küldése vissza a React Native-nek
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'loaded', count: data.elements.length }));
        })
        .catch(err => {
           window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', msg: err.toString() }));
        });
    }

    // Nyitvatartás ellenőrzése
    function checkIfOpen(openingHours) {
      if (!openingHours || openingHours.trim() === '') return true; // ha nincs info, feltételezzük nyitva
      
      const now = new Date();
      const dayOfWeek = now.getDay();
      const hours = now.getHours();
      const minutes = now.getMinutes();
      const currentTime = hours * 60 + minutes;
      
      // Egyszerű nap-alapú keresés
      const days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
      const dayCode = days[dayOfWeek];
      
      // OSM nyitvatartás formátum: "Mo-Fr 08:00-22:00; Sa 10:00-24:00; Su off"
      const parts = openingHours.split(';').map(p => p.trim());
      
      for (let part of parts) {
        if (part === 'off' || part === '24/7') {
          if (part === '24/7') return true;
          continue;
        }
        
        // Pl: "Mo-Fr 08:00-22:00" vagy "Sa 10:00-24:00"
        if (part.includes(dayCode)) {
          const timePart = part.split(' ').slice(1).join(' '); // "08:00-22:00"
          const times = timePart.split('-');
          if (times.length === 2) {
            const [startStr, endStr] = times;
            const [startH, startM] = startStr.split(':').map(Number);
            const [endH, endM] = endStr.split(':').map(Number);
            
            const startTime = startH * 60 + startM;
            let endTime = endH * 60 + endM;
            
            // Ha végzés után (pl 24:00 = 0 óra másnap), handlezzük
            if (endTime < startTime) endTime += 24 * 60;
            
            if (currentTime >= startTime && currentTime < endTime) {
              return true;
            }
          }
        }
      }
      
      return false;
    }

    function updateLocation(lat, lng) {
      map.setView([lat, lng], map.getZoom());
      if (userMarker) userMarker.setLatLng([lat, lng]);
      else userMarker = L.marker([lat, lng], { icon: userIcon }).addTo(map);
      searchPlaces();
    }

    // Fogadjuk a React Native-ből érkező üzeneteket (helyzetfrissítések)
    function handleMessage(event) {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        console.log('WebView üzenet érkezett:', data);
        
        if (data && data.type === 'location' && data.lat && data.lng) {
          updateLocation(data.lat, data.lng);
        }
        if (data && data.type === 'zoom_in') {
          try { map.zoomIn(); } catch(e){}
        }
        if (data && data.type === 'zoom_out') {
          try { map.zoomOut(); } catch(e){}
        }
        if (data && data.type === 'search_here') {
          try { searchPlaces(); } catch(e){}
        }
        if (data && data.type === 'center_to_location' && data.lat && data.lng) {
          try { map.setView([data.lat, data.lng], map.getZoom()); } catch(e){}
        }
        if (data && data.type === 'navigate_and_search' && data.lat && data.lng) {
          try {
            console.log('Navigálás és keresés:', data.lat, data.lng);
            map.setView([data.lat, data.lng], 15);
            searchPlaces();
          } catch(e){ console.error('Hiba navigate_and_search alatt:', e); }
        }
        if (data && data.type === 'refresh_places') {
          try {
            console.log('Helyeket frissítjük...');
            searchPlaces();
          } catch(e){ console.error('Hiba refresh_places alatt:', e); }
        }
      } catch(e) { console.error('Message handler hiba:', e); }
    }

    // Üzenetkezelő - több módszer, hogy biztosan működjön
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready' }));
    }
    
    document.addEventListener('message', handleMessage);
    window.addEventListener('message', handleMessage);

    // Azonnali keresés indítása
    searchPlaces();
  </script>
</body>
</html>
`;

// --- MOCK ADATOK ---
const MOCK_PROFILES = [
  { id: 1, name: "Anna", age: 23, bio: "Csak egy sörre ugrottam le...", interest: "Techno & Fröccs", img: "👩" },
  { id: 2, name: "Dávid", age: 26, bio: "Keresem a wingmanem.", interest: "Rock & Whiskey", img: "👨" },
];

const MOCK_CHATS = [
  { id: 1, name: "Péntek Esti Brigád", lastMsg: "Mikor indulunk?", time: "10:30", isGroup: true },
  { id: 2, name: "Anna", lastMsg: "Ott találkozunk!", time: "Most", isGroup: false },
];

// --- KÉPERNYŐK ---

const MapScreen = ({ onLocationChange }) => {
  const [location, setLocation] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const webviewRef = React.useRef(null);
  const appState = React.useRef(AppState.currentState);

  useEffect(() => {
    if (onLocationChange) {
      onLocationChange(location);
    }
  }, [location, onLocationChange]);

  useEffect(() => {
    let subscription;
    (async () => {
      setIsLoading(true);
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Hiba', 'Kell a helyzeted a térképhez!');
          // Fallback: Zalaegerszeg
          setLocation({ latitude: 46.8417, longitude: 16.8416 });
          setIsLoading(false);
          return;
        }

        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest, maximumAge: 10000, timeout: 5000 });
        if (loc && loc.coords) setLocation(loc.coords);

        // Start watching position and update location state periodically
        subscription = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 20, timeInterval: 8000 }, (pos) => {
          if (pos && pos.coords) setLocation(pos.coords);
        });
      } catch (err) {
        Alert.alert('Hiba', 'Nem sikerült lekérni a helyzetet, fallback használva.');
        setLocation({ latitude: 46.8417, longitude: 16.8416 });
      } finally {
        setIsLoading(false);
      }
    })();

    return () => { if (subscription) subscription.remove && subscription.remove(); };
  }, []);

  // AppState listener: frissítés az app-ba visszatéréskor
  useEffect(() => {
    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
    };
  }, []);

  const handleAppStateChange = (nextAppState) => {
    if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
      // Az app ismét aktív lett, frissítjük a helyeket
      console.log('App visszatért, frissítés...');
      if (webviewRef.current) {
        webviewRef.current.postMessage(JSON.stringify({ type: 'refresh_places' }));
      }
    }

    appState.current = nextAppState;
  };

  const handleWebViewMessage = (event) => {
    const data = JSON.parse(event.nativeEvent.data);
    if (data.type === 'loaded') {
      setIsLoading(false);
    }
  };

  // Keresés város neve alapján
  const handleCitySearch = async (cityName) => {
    if (!cityName || cityName.trim().length === 0) return;
    
    try {
      setIsLoading(true);
      console.log('Keresés indítása:', cityName);
      
      // Nominatim geocoding API
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(cityName)}&format=json&limit=1`,
        { headers: { 'User-Agent': 'BuzzMatchApp' } }
      );
      const data = await response.json();
      console.log('Geocoding eredmény:', data);
      
      if (data && data.length > 0) {
        const result = data[0];
        const lat = parseFloat(result.lat);
        const lng = parseFloat(result.lon);
        
        console.log('Navigálás ide:', lat, lng);
        
        // Navigáció a városra és keresés indítása
        if (webviewRef.current) {
          webviewRef.current.postMessage(JSON.stringify({
            type: 'navigate_and_search',
            lat: lat,
            lng: lng
          }));
          
          // Timeout: ha 3 mp után nem kapunk loaded üzenetet, lezárjuk a loadinget
          setTimeout(() => {
            setIsLoading(false);
          }, 3000);
        } else {
          console.log('WebView ref nem érhető el');
          setIsLoading(false);
        }
        setSearchText('');
        setSuggestions([]);
        setShowSuggestions(false);
      } else {
        Alert.alert('Hiba', 'Város nem található');
        setIsLoading(false);
      }
    } catch (err) {
      console.log('Keresés hiba:', err);
      Alert.alert('Hiba', 'Keresés sikertelen: ' + err.message);
      setIsLoading(false);
    }
  };

  // Autocomplete keresés
  const handleSearchTextChange = async (text) => {
    setSearchText(text);
    
    if (text.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(text)}&format=json&limit=15&countrycodes=hu&addressdetails=1`,
        { headers: { 'User-Agent': 'BuzzMatchApp' } }
      );
      const data = await response.json();
      console.log('Autocomplete javaslatok (szűrés előtt):', data);
      
      // Szűrés: csak falvak, városok, települések (nem megyék, nem POI-k)
      const filtered = data.filter(item => {
        const type = item.type ? item.type.toLowerCase() : '';
        const className = item.class ? item.class.toLowerCase() : '';
        
        // Megengedett típusok: város, község, falvaközi, település
        const allowedTypes = ['city', 'town', 'village', 'hamlet', 'suburb', 'residential', 'neighbourhood'];
        
        // Kizárt: administrative (megye, régió), amenity, building, tourism stb.
        const blockedClasses = ['administrative', 'amenity', 'building', 'tourism', 'leisure', 'shop', 'office', 'craft', 'emergency'];
        
        // Ha a class-ben van blokkolt érték, kizárjuk
        if (blockedClasses.includes(className)) {
          return false;
        }
        
        // Ha típusa megfelel, megtartjuk
        if (allowedTypes.includes(type)) {
          return true;
        }
        
        // Ha nincs típusa de a class nem blokkolt, megtartjuk (sok város így van)
        if (!type && !blockedClasses.includes(className)) {
          return true;
        }
        
        return false;
      });

      console.log('Szűrt javaslatok:', filtered);
      
      if (filtered && filtered.length > 0) {
        setSuggestions(filtered);
        setShowSuggestions(true);
      } else {
        setSuggestions([]);
        setShowSuggestions(false);
      }
    } catch (err) {
      console.log('Autocomplete hiba:', err);
      setSuggestions([]);
    }
  };

  // Javaslat kiválasztása
  const handleSelectSuggestion = (suggestion) => {
    const lat = parseFloat(suggestion.lat);
    const lng = parseFloat(suggestion.lon);
    const displayName = suggestion.display_name;

    console.log('Javaslat kiválasztva:', displayName, lat, lng);

    try {
      setIsLoading(true);
      
      if (webviewRef.current) {
        webviewRef.current.postMessage(JSON.stringify({
          type: 'navigate_and_search',
          lat: lat,
          lng: lng
        }));
        
        setTimeout(() => {
          setIsLoading(false);
        }, 3000);
      }
      
      setSearchText('');
      setSuggestions([]);
      setShowSuggestions(false);
    } catch (err) {
      console.log('Kiválasztási hiba:', err);
      setIsLoading(false);
    }
  };

  // Post location updates to the WebView whenever location changes
  useEffect(() => {
    if (location && webviewRef.current) {
      try {
        webviewRef.current.postMessage(JSON.stringify({ type: 'location', lat: location.latitude, lng: location.longitude }));
      } catch (e) { console.warn('PostMessage failed', e); }
    }
  }, [location]);

  return (
    <View style={styles.container}>
      {/* KERESŐSÁV + AUTOCOMPLETE */}
      <View style={styles.searchSection}>
        <View style={styles.searchContainer}>
          <Search size={20} color="#94a3b8" />
          <TextInput 
            placeholder="Keress helyet, piát..." 
            placeholderTextColor="#64748b"
            style={styles.searchInput}
            value={searchText}
            onChangeText={handleSearchTextChange}
            onSubmitEditing={() => handleCitySearch(searchText)}
            returnKeyType="search"
          />
        </View>

        {/* AUTOCOMPLETE JAVASLATOK */}
        {showSuggestions && suggestions.length > 0 && (
          <View style={styles.suggestionsContainer}>
            {suggestions.map((suggestion, index) => {
              // Kivonjuk a település nevét az address részből
              const settlementName = suggestion.address?.city || suggestion.address?.town || suggestion.address?.village || suggestion.address?.hamlet || suggestion.name || suggestion.display_name;
              
              return (
                <TouchableOpacity
                  key={index}
                  style={styles.suggestionItem}
                  onPress={() => handleSelectSuggestion(suggestion)}
                >
                  <Text style={styles.suggestionText} numberOfLines={1}>{settlementName}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {/* WEBVIEW TÉRKÉP */}
      {location ? (
        <WebView
          ref={webviewRef}
          originWhitelist={['*']}
          source={{ html: getMapHtml(location.latitude, location.longitude) }}
          style={{ flex: 1, backgroundColor: '#0f172a' }}
          onMessage={handleWebViewMessage}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          mixedContentMode="always"
          startInLoadingState={true}
          onError={(e) => {
            console.warn('WebView error:', e.nativeEvent);
            setIsLoading(false);
          }}
        />
      ) : (
        <View style={{flex: 1, alignItems: 'center', justifyContent: 'center'}}>
           <RefreshCw size={30} color="#fbbf24" className="animate-spin" />
           <Text style={{color: 'white', marginTop: 10}}>Helyzet meghatározása...</Text>
        </View>
      )}

      {/* ZOOM GOMBOK (jobb alsó sarok) */}
      <View style={styles.zoomContainer} pointerEvents="box-none">
        <View style={styles.zoomButtons}>
          <TouchableOpacity
            style={styles.zoomBtn}
            onPress={() => webviewRef.current && webviewRef.current.postMessage(JSON.stringify({ type: 'zoom_in' }))}
          >
            <Text style={{fontSize:20, fontWeight: '700', color: '#0f172a'}}>+</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.zoomBtn, {marginTop: 10}]}
            onPress={() => webviewRef.current && webviewRef.current.postMessage(JSON.stringify({ type: 'zoom_out' }))}
          >
            <Text style={{fontSize:20, fontWeight: '700', color: '#0f172a'}}>−</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.zoomBtn, {marginTop: 10}]}
            onPress={() => {
              if (location && webviewRef.current) {
                webviewRef.current.postMessage(JSON.stringify({ type: 'center_to_location', lat: location.latitude, lng: location.longitude }));
              }
            }}
          >
            <Text style={{fontSize:16, fontWeight: '700', color: '#0f172a'}}>📍</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* GOMB */}
      <TouchableOpacity
        style={styles.searchButton}
        onPress={() => {
          setIsLoading(true);
          if (webviewRef.current && webviewRef.current.postMessage) {
            webviewRef.current.postMessage(JSON.stringify({ type: 'search_here' }));
          } else {
            Alert.alert('Hiba', 'Térkép nem elérhető.');
            setIsLoading(false);
          }
        }}
      >
        {isLoading ? (
          <RefreshCw size={16} color="#0f172a" />
        ) : (
          <MapPin size={16} color="#0f172a" />
        )}
        <Text style={styles.searchButtonText}>
          {isLoading ? "Helyek betöltése..." : "Helyek frissítése"}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

// ... (A Chat és Profil komponensek változatlanok) ...
const EventsScreen = ({ location }) => {
  const [events, setEvents] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(true);

  useEffect(() => {
    if (location) {
      fetchNearbyEvents(location.latitude, location.longitude);
    }
  }, [location]);

  const fetchNearbyEvents = async (lat, lng) => {
    setEventsLoading(true);
    try {
      // Overpass API: bárokat és szórakozóhelyeket keresünk a közelben
      const query = `
        [out:json][timeout:25];
        (
          node["amenity"~"bar|pub|nightclub|theatre|cinema|concert_hall"](around:3000,${lat},${lng});
          way["amenity"~"bar|pub|nightclub|theatre|cinema|concert_hall"](around:3000,${lat},${lng});
        );
        out center;
      `;

      const response = await fetch(
        `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`
      );
      const data = await response.json();

      // Mock programok generálása - a valós alkalmazásban ezt egy szerver szolgáltatná
      const mockPrograms = data.elements?.slice(0, 10).map((el, idx) => ({
        id: el.id,
        name: el.tags?.name || `Program ${idx + 1}`,
        venue: el.tags?.name || "Ismeretlen hely",
        type: el.tags?.amenity || "Program",
        date: new Date(Date.now() + Math.random() * 7 * 24 * 60 * 60 * 1000).toLocaleDateString('hu-HU'),
        time: `${Math.floor(Math.random() * 12) + 20}:00`,
        description: "Élő zene, DJ, szórakozás",
        icon: el.tags?.amenity === 'nightclub' ? '🎵' : el.tags?.amenity === 'theatre' || el.tags?.amenity === 'cinema' ? '🎬' : '🍺'
      })) || [];

      setEvents(mockPrograms);
    } catch (err) {
      console.log('Programok betöltése hiba:', err);
      setEvents([]);
    } finally {
      setEventsLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.headerTitle}>Közeli Programok</Text>
      <ScrollView style={{padding: 16}}>
        {eventsLoading ? (
          <View style={{alignItems: 'center', justifyContent: 'center', paddingTop: 50}}>
            <RefreshCw size={30} color="#fbbf24" />
            <Text style={{color: '#94a3b8', marginTop: 10}}>Programok betöltése...</Text>
          </View>
        ) : events.length > 0 ? (
          events.map(event => (
            <TouchableOpacity key={event.id} style={styles.eventCard}>
              <View style={styles.eventIcon}>
                <Text style={{fontSize: 32}}>{event.icon}</Text>
              </View>
              <View style={{flex: 1}}>
                <Text style={styles.eventName}>{event.name}</Text>
                <Text style={styles.eventVenue}>{event.venue}</Text>
                <Text style={styles.eventType}>{event.type}</Text>
                <View style={{flexDirection: 'row', justifyContent: 'space-between', marginTop: 8}}>
                  <Text style={styles.eventDate}>📅 {event.date}</Text>
                  <Text style={styles.eventTime}>🕐 {event.time}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))
        ) : (
          <View style={{alignItems: 'center', justifyContent: 'center', paddingTop: 50}}>
            <Text style={{color: '#94a3b8', fontSize: 16}}>Nincsenek közeli programok</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const ChatScreen = () => (
  <View style={styles.container}>
    <Text style={styles.headerTitle}>Üzenetek</Text>
    <ScrollView style={{padding: 16}}>
      {MOCK_CHATS.map(chat => (
        <TouchableOpacity key={chat.id} style={styles.chatItem}>
          <View style={[styles.avatar, { backgroundColor: chat.isGroup ? '#ea580c' : '#2563eb' }]}>
            {chat.isGroup ? <Users size={20} color="white" /> : <User size={20} color="white" />}
          </View>
          <View style={{flex: 1}}>
            <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
              <Text style={styles.chatName}>{chat.name}</Text>
              <Text style={styles.chatTime}>{chat.time}</Text>
            </View>
            <Text style={styles.chatMsg}>{chat.lastMsg}</Text>
          </View>
        </TouchableOpacity>
      ))}
    </ScrollView>
  </View>
);

const ProfileScreen = () => (
  <View style={styles.container}>
    <View style={styles.profileHeader}>
      <View style={styles.profilePic}>
        <Text style={{fontSize: 50}}>😎</Text>
      </View>
      <Text style={styles.profileName}>Gipsz Jakab</Text>
      <View style={styles.verifiedBadge}>
        <Shield size={12} color="#22c55e" />
        <Text style={styles.verifiedText}>VERIFIED</Text>
      </View>
    </View>
    <View style={{padding: 20}}>
      {['Fiók beállítások', 'Értesítések', 'Adatvédelem'].map((item, i) => (
        <TouchableOpacity key={i} style={styles.settingItem}>
          <Text style={styles.settingText}>{item}</Text>
          <Navigation size={16} color="#64748b" style={{transform: [{rotate: '90deg'}]}} />
        </TouchableOpacity>
      ))}
    </View>
  </View>
);

// --- FŐ NAVIGÁCIÓS KERET ---
export default function App() {
  const [activeTab, setActiveTab] = useState('map');
  const [globalLocation, setGlobalLocation] = useState(null);

  // Az aktuális helyzet nyomon követése a MapScreen-ből
  // Ez egy egyszerűsítés; a valós alkalmazásban közös state management kellene (Context/Redux)

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#0f172a" />
      <View style={styles.mainContent}>
        {activeTab === 'map' && <MapScreen onLocationChange={setGlobalLocation} />}
        {activeTab === 'events' && <EventsScreen location={globalLocation} />}
        {activeTab === 'chat' && <ChatScreen />}
        {activeTab === 'profile' && <ProfileScreen />}
      </View>
      <View style={styles.tabBar}>
        <NavButton icon={MapPin} label="Térkép" active={activeTab === 'map'} onPress={() => setActiveTab('map')} />
        <NavButton icon={Calendar} label="Programok" active={activeTab === 'events'} onPress={() => setActiveTab('events')} />
        <NavButton icon={MessageCircle} label="Chat" active={activeTab === 'chat'} onPress={() => setActiveTab('chat')} />
        <NavButton icon={User} label="Profil" active={activeTab === 'profile'} onPress={() => setActiveTab('profile')} />
      </View>
    </SafeAreaView>
  );
}

const NavButton = ({ icon: Icon, label, active, onPress }) => (
  <TouchableOpacity onPress={onPress} style={styles.navButton}>
    <Icon size={24} color={active ? '#fbbf24' : '#64748b'} strokeWidth={active ? 2.5 : 2} />
    <Text style={[styles.navText, { color: active ? '#fbbf24' : '#64748b' }]}>{label}</Text>
  </TouchableOpacity>
);

// --- STÍLUSOK ---
const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#0f172a', paddingTop: Platform.OS === 'android' ? 30 : 0 },
  mainContent: { flex: 1, backgroundColor: '#0f172a' },
  container: { flex: 1 },
  // Térkép
  searchSection: { position: 'absolute', top: 20, left: 20, right: 20, zIndex: 15 },
  searchContainer: {
    backgroundColor: 'rgba(30, 41, 59, 0.9)', borderRadius: 25,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, height: 50,
    borderWidth: 1, borderColor: '#475569'
  },
  searchInput: { flex: 1, marginLeft: 10, color: 'white' },
  suggestionsContainer: {
    marginTop: 5,
    backgroundColor: 'rgba(30, 41, 59, 0.95)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#475569',
    maxHeight: 200,
    overflow: 'hidden'
  },
  suggestionItem: {
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#334155'
  },
  suggestionText: { color: '#e2e8f0', fontSize: 14 },
  searchButton: {
    position: 'absolute', top: 80, alignSelf: 'center', zIndex: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.9)', paddingHorizontal: 20, paddingVertical: 10,
    borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 8,
    shadowColor: "#000", shadowOffset: {width: 0, height: 2}, shadowOpacity: 0.25, elevation: 5
  },
  searchButtonText: { color: '#0f172a', fontWeight: 'bold', fontSize: 12 },
  // Match
  centerContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  matchCard: {
    width: '100%', height: 500, backgroundColor: '#1e293b', borderRadius: 30, overflow: 'hidden',
    borderWidth: 1, borderColor: '#334155', marginBottom: 30
  },
  matchImagePlaceholder: { flex: 1, backgroundColor: '#334155', alignItems: 'center', justifyContent: 'center' },
  matchInfo: { padding: 20 },
  matchName: { color: 'white', fontSize: 28, fontWeight: 'bold' },
  matchInterest: { color: '#fbbf24', fontSize: 16, fontWeight: 'bold', marginVertical: 5 },
  matchBio: { color: '#94a3b8', fontStyle: 'italic' },
  matchButtons: { flexDirection: 'row', gap: 30 },
  roundBtn: { width: 64, height: 64, borderRadius: 32, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1e293b' },
  // Events
  eventCard: { flexDirection: 'row', alignItems: 'center', padding: 15, backgroundColor: '#1e293b', borderRadius: 15, marginBottom: 10, borderLeftWidth: 4, borderLeftColor: '#fbbf24' },
  eventIcon: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#334155', alignItems: 'center', justifyContent: 'center', marginRight: 15 },
  eventName: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  eventVenue: { color: '#fbbf24', fontSize: 13, marginTop: 4 },
  eventType: { color: '#94a3b8', fontSize: 12, marginTop: 2 },
  eventDate: { color: '#64748b', fontSize: 12 },
  eventTime: { color: '#f97316', fontSize: 12, fontWeight: 'bold' },
  // Chat
  headerTitle: { fontSize: 28, fontWeight: 'bold', color: 'white', margin: 20, marginTop: 60 },
  chatItem: { flexDirection: 'row', alignItems: 'center', padding: 15, backgroundColor: '#1e293b', borderRadius: 15, marginBottom: 10 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginRight: 15 },
  chatName: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  chatTime: { color: '#64748b', fontSize: 12 },
  chatMsg: { color: '#94a3b8', fontSize: 14 },
  // Profile
  profileHeader: { alignItems: 'center', paddingVertical: 40 },
  profilePic: { width: 100, height: 100, borderRadius: 50, backgroundColor: '#1e293b', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#ea580c', marginBottom: 15 },
  profileName: { color: 'white', fontSize: 24, fontWeight: 'bold' },
  verifiedBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1e293b', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, marginTop: 10, gap: 5 },
  verifiedText: { color: '#94a3b8', fontSize: 10, fontWeight: 'bold' },
  settingItem: { flexDirection: 'row', justifyContent: 'space-between', padding: 20, backgroundColor: '#1e293b', borderRadius: 15, marginBottom: 10 },
  settingText: { color: 'white', fontSize: 16 },
  // Tab Bar
  tabBar: { flexDirection: 'row', height: 80, backgroundColor: '#0f172a', borderTopWidth: 1, borderTopColor: '#1e293b', paddingHorizontal: 10 },
  navButton: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 10 },
  navText: { fontSize: 10, marginTop: 4, fontWeight: '500' }
  ,
  zoomContainer: { position: 'absolute', right: 16, bottom: 90, zIndex: 20 },
  zoomButtons: { backgroundColor: 'transparent', alignItems: 'center' },
  zoomBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOffset: {width:0,height:2}, shadowOpacity: 0.25, elevation: 5 }
});