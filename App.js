import * as Location from 'expo-location';
import { Beer, Heart, MapPin, MessageCircle, Navigation, RefreshCw, Search, Shield, User, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, Dimensions, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import MapView, { Marker, UrlTile } from 'react-native-maps';

// --- MOCK ADATOK ---
const MOCK_PROFILES = [
  { id: 1, name: "Anna", age: 23, bio: "Csak egy sörre ugrottam le...", interest: "Techno & Fröccs", img: "👩" },
  { id: 2, name: "Dávid", age: 26, bio: "Keresem a wingmanem.", interest: "Rock & Whiskey", img: "👨" },
];

const MOCK_CHATS = [
  { id: 1, name: "Péntek Esti Brigád", lastMsg: "Mikor indulunk?", time: "10:30", isGroup: true },
  { id: 2, name: "Anna", lastMsg: "Ott találkozunk!", time: "Most", isGroup: false },
];

// Képernyő méretek
const { width, height } = Dimensions.get('window');

// --- KÉPERNYŐK ---

const MapScreen = () => {
  const mapRef = useRef(null);
  const [location, setLocation] = useState(null);
  const [places, setPlaces] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState(null);

  // Helyzet lekérése induláskor
  useEffect(() => {
    (async () => {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Engedély megtagadva', 'A térkép használatához szükség van a helyzetedre.');
        return;
      }

      let location = await Location.getCurrentPositionAsync({});
      setLocation(location.coords);
      
      // Kezdő nézet beállítása
      if (mapRef.current) {
        mapRef.current.animateToRegion({
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
          latitudeDelta: 0.015,
          longitudeDelta: 0.015,
        });
      }
      
      // Automatikus keresés indítása
      searchNearbyPlaces(location.coords);
    })();
  }, []);

  const searchNearbyPlaces = async (coords) => {
    if (!coords) return;
    setIsLoading(true);

    // Overpass API lekérdezés (Ugyanaz, mint a webes verzióban)
    const query = `
      [out:json][timeout:25];
      (
        node["amenity"~"bar|pub|nightclub"](around:1500,${coords.latitude},${coords.longitude});
        way["amenity"~"bar|pub|nightclub"](around:1500,${coords.latitude},${coords.longitude});
      );
      out center;
    `;

    try {
      const response = await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`);
      const data = await response.json();
      
      const newPlaces = data.elements.map(el => ({
        id: el.id,
        name: el.tags.name || "Névtelen Hely",
        type: el.tags.amenity || "Bar",
        latitude: el.lat || el.center.lat,
        longitude: el.lon || el.center.lon,
        opening_hours: el.tags.opening_hours
      }));

      setPlaces(newPlaces);
    } catch (error) {
      console.log(error);
      Alert.alert("Hiba", "Nem sikerült betölteni a helyeket.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* KERESŐSÁV */}
      <View style={styles.searchContainer}>
        <Search size={20} color="#94a3b8" />
        <TextInput 
          placeholder="Keress helyet, piát..." 
          placeholderTextColor="#64748b"
          style={styles.searchInput}
        />
      </View>

      {/* TÉRKÉP (OSM Tiles) */}
      <MapView
        ref={mapRef}
        style={styles.map}
        mapType={Platform.OS === 'android' ? "none" : "standard"} // Androidon elrejtjük a Google térképet
        rotateEnabled={false}
      >
        {/* Sötét módú térkép csempék (Dark Matter) */}
        <UrlTile 
          urlTemplate="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png" 
          maximumZ={19} 
          flipY={false}
        />

        {/* Saját pozíció marker */}
        {location && (
          <Marker coordinate={{ latitude: location.latitude, longitude: location.longitude }}>
            <View style={styles.userMarker} />
          </Marker>
        )}

        {/* Helyek markerei */}
        {places.map(place => (
          <Marker
            key={place.id}
            coordinate={{ latitude: place.latitude, longitude: place.longitude }}
            onPress={() => setSelectedPlace(place)}
          >
            <View style={styles.barMarker}>
              <Beer size={12} color="white" />
            </View>
          </Marker>
        ))}
      </MapView>

      {/* KERESÉS GOMB */}
      <TouchableOpacity 
        style={styles.searchButton} 
        onPress={() => searchNearbyPlaces(location)}
      >
        {isLoading ? (
          <RefreshCw size={16} color="#0f172a" />
        ) : (
          <MapPin size={16} color="#0f172a" />
        )}
        <Text style={styles.searchButtonText}>
          {isLoading ? "Betöltés..." : "Helyek frissítése"}
        </Text>
      </TouchableOpacity>

      {/* HELY INFO MODAL (ALUL) */}
      {selectedPlace && (
        <View style={styles.placeCard}>
          <View style={styles.placeHeader}>
            <View>
              <Text style={styles.placeName}>{selectedPlace.name}</Text>
              <Text style={styles.placeType}>{selectedPlace.type.toUpperCase()}</Text>
            </View>
            <TouchableOpacity onPress={() => setSelectedPlace(null)} style={styles.closeButton}>
              <X size={20} color="white" />
            </TouchableOpacity>
          </View>
          
          <View style={styles.promoBox}>
            <Beer size={20} color="#ea580c" />
            <View style={{marginLeft: 10}}>
              <Text style={styles.promoTitle}>NYITVATARTÁS</Text>
              <Text style={styles.promoText}>{selectedPlace.opening_hours || "Nincs adat"}</Text>
            </View>
          </View>

          <View style={styles.actionButtons}>
            <TouchableOpacity style={styles.btnSecondary}><Text style={styles.btnTextSec}>Útvonal</Text></TouchableOpacity>
            <TouchableOpacity style={styles.btnPrimary}><Text style={styles.btnTextPri}>Becsekkolás</Text></TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
};

const MatchScreen = () => (
  <View style={styles.centerContainer}>
    <View style={styles.matchCard}>
      <View style={styles.matchImagePlaceholder}>
        <Text style={{fontSize: 80}}>👩</Text>
      </View>
      <View style={styles.matchInfo}>
        <Text style={styles.matchName}>Anna, 23</Text>
        <Text style={styles.matchInterest}>Techno & Fröccs</Text>
        <Text style={styles.matchBio}>"Csak egy sörre ugrottam le..."</Text>
      </View>
    </View>
    <View style={styles.matchButtons}>
      <TouchableOpacity style={[styles.roundBtn, {borderColor: '#ef4444'}]}>
        <X size={32} color="#ef4444" />
      </TouchableOpacity>
      <TouchableOpacity style={[styles.roundBtn, {borderColor: '#22c55e'}]}>
        <Heart size={32} color="#22c55e" fill="#22c55e" />
      </TouchableOpacity>
    </View>
  </View>
);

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

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#0f172a" />
      
      <View style={styles.mainContent}>
        {activeTab === 'map' && <MapScreen />}
        {activeTab === 'match' && <MatchScreen />}
        {activeTab === 'chat' && <ChatScreen />}
        {activeTab === 'profile' && <ProfileScreen />}
      </View>

      {/* ALSÓ TAB BAR */}
      <View style={styles.tabBar}>
        <NavButton icon={MapPin} label="Térkép" active={activeTab === 'map'} onPress={() => setActiveTab('map')} />
        <NavButton icon={Beer} label="Match" active={activeTab === 'match'} onPress={() => setActiveTab('match')} />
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

// --- STÍLUSOK (Tailwind átirat) ---
const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#0f172a' },
  mainContent: { flex: 1, backgroundColor: '#0f172a' },
  container: { flex: 1 },
  
  // Térkép
  map: { width: '100%', height: '100%' },
  searchContainer: {
    position: 'absolute', top: 50, left: 20, right: 20, zIndex: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.9)', borderRadius: 25,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, height: 50,
    borderWidth: 1, borderColor: '#475569'
  },
  searchInput: { flex: 1, marginLeft: 10, color: 'white' },
  searchButton: {
    position: 'absolute', top: 110, alignSelf: 'center', zIndex: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.9)', paddingHorizontal: 20, paddingVertical: 10,
    borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 8,
    shadowColor: "#000", shadowOffset: {width: 0, height: 2}, shadowOpacity: 0.25, shadowRadius: 3.84, elevation: 5
  },
  searchButtonText: { color: '#0f172a', fontWeight: 'bold', fontSize: 12 },
  
  // Markerek
  userMarker: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#3b82f6', borderWidth: 2, borderColor: 'white' },
  barMarker: {
    backgroundColor: '#ea580c', width: 24, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'white'
  },

  // Kártyák (Modal)
  placeCard: {
    position: 'absolute', bottom: 20, left: 20, right: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.95)', borderRadius: 20, padding: 20,
    borderWidth: 1, borderColor: '#ea580c'
  },
  placeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  placeName: { color: 'white', fontSize: 20, fontWeight: 'bold' },
  placeType: { color: '#94a3b8', fontSize: 12, marginTop: 4 },
  closeButton: { padding: 5, backgroundColor: '#334155', borderRadius: 15 },
  promoBox: {
    backgroundColor: 'rgba(234, 88, 12, 0.15)', padding: 12, borderRadius: 12,
    marginTop: 15, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(234, 88, 12, 0.3)'
  },
  promoTitle: { color: '#fed7aa', fontSize: 10, fontWeight: 'bold' },
  promoText: { color: 'white', fontWeight: 'bold', fontSize: 14 },
  actionButtons: { flexDirection: 'row', gap: 10, marginTop: 15 },
  btnSecondary: { flex: 1, backgroundColor: '#334155', padding: 12, borderRadius: 12, alignItems: 'center' },
  btnPrimary: { flex: 2, backgroundColor: '#ea580c', padding: 12, borderRadius: 12, alignItems: 'center' },
  btnTextSec: { color: 'white', fontWeight: 'bold' },
  btnTextPri: { color: 'white', fontWeight: 'bold' },

  // Match Screen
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

  // Chat Screen
  headerTitle: { fontSize: 28, fontWeight: 'bold', color: 'white', margin: 20, marginTop: 60 },
  chatItem: { flexDirection: 'row', alignItems: 'center', padding: 15, backgroundColor: '#1e293b', borderRadius: 15, marginBottom: 10 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginRight: 15 },
  chatName: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  chatTime: { color: '#64748b', fontSize: 12 },
  chatMsg: { color: '#94a3b8', fontSize: 14 },

  // Profile Screen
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
});