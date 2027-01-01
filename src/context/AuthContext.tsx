import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGooglePopup,
  signOutUser,
} from '../lib/firebase';
import {
  ADMIN_EMAIL,
  type PrivateUserInfo,
  type PublicProfile,
} from '../lib/types';
import { slugifyUsername } from '../lib/utils';

interface AuthContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  publicProfile: PublicProfile | null;
  privateInfo: PrivateUserInfo | null;
  isAdmin: boolean;
  needsOnboarding: boolean;
  authModalOpen: boolean;
  authModalMode: 'signin' | 'signup';
  openAuthModal: (mode?: 'signin' | 'signup') => void;
  closeAuthModal: () => void;
  loginWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
  completeOnboarding: (payload: {
    firstName: string;
    lastName: string;
    username: string;
    whatsapp: string;
    category: string;
    bio: string;
    country: string;
    city: string;
    photoUrl?: string;
  }) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<PrivateUserInfo | null>(null);
  const [isAdminFlag, setIsAdminFlag] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signup');

  const loadUserRecords = useCallback(async (user: User | null): Promise<boolean> => {
    if (!user) {
      setPublicProfile(null);
      setPrivateInfo(null);
      setIsAdminFlag(false);
      setNeedsOnboarding(false);
      return false;
    }

    const emailAdmin = Boolean(
      user.emailVerified && user.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    );

    try {
      const pubRef = doc(db, 'publicProfiles', user.uid);
      const privRef = doc(db, 'users', user.uid, 'private', 'info');
      const [pubSnap, privSnap] = await Promise.all([getDoc(pubRef), getDoc(privRef)]);

      let adminDocExists = false;
      if (!emailAdmin) {
        try {
          const admSnap = await getDoc(doc(db, 'admins', user.uid));
          adminDocExists = admSnap.exists();
        } catch {
          adminDocExists = false;
        }
      }

      setIsAdminFlag(emailAdmin || adminDocExists);

      if (pubSnap.exists() && privSnap.exists()) {
        setPublicProfile(pubSnap.data() as PublicProfile);
        setPrivateInfo(privSnap.data() as PrivateUserInfo);
        setNeedsOnboarding(false);
        return false;
      } else {
        setPublicProfile(pubSnap.exists() ? (pubSnap.data() as PublicProfile) : null);
        setPrivateInfo(privSnap.exists() ? (privSnap.data() as PrivateUserInfo) : null);
        setNeedsOnboarding(true);
        return true;
      }
    } catch (error) {
      console.error('Error loading user profile:', error);
      setNeedsOnboarding(true);
      return true;
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      try {
        await loadUserRecords(user);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [loadUserRecords]);

  const openAuthModal = useCallback((mode: 'signin' | 'signup' = 'signup') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const loginWithGoogle = useCallback(async (): Promise<boolean> => {
    const res = await signInWithGooglePopup();
    return await loadUserRecords(res.user);
  }, [loadUserRecords]);

  const logout = useCallback(async () => {
    await signOutUser();
    setPublicProfile(null);
    setPrivateInfo(null);
    setIsAdminFlag(false);
    setNeedsOnboarding(false);
  }, []);

  const completeOnboarding = useCallback(
    async (payload: {
      firstName: string;
      lastName: string;
      username: string;
      whatsapp: string;
      category: string;
      bio: string;
      country: string;
      city: string;
      photoUrl?: string;
    }) => {
      const user = auth.currentUser;
      if (!user) throw new Error('Vous devez être connecté.');

      const uid = user.uid;
      const slug = slugifyUsername(payload.username || `${payload.firstName}-${payload.lastName}`);
      const displayName = `${payload.firstName.trim()} ${payload.lastName.trim()}`.trim();

      // Check username uniqueness
      const slugRef = doc(db, 'usernames', slug);
      let finalSlug = slug;
      try {
        const slugSnap = await getDoc(slugRef);
        if (slugSnap.exists() && slugSnap.data()?.uid !== uid) {
          finalSlug = `${slug.slice(0, 26)}-${Math.random().toString(36).slice(2, 6)}`;
        }
      } catch {
        // Proceed with reservation attempt
      }

      try {
        await setDoc(doc(db, 'usernames', finalSlug), {
          uid,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Already reserved by this user or exists
      }

      const pubRef = doc(db, 'publicProfiles', uid);
      const privRef = doc(db, 'users', uid, 'private', 'info');
      const existingPub = await getDoc(pubRef);
      const existingPriv = await getDoc(privRef);

      try {
        if (!existingPub.exists()) {
          await setDoc(pubRef, {
            uid,
            displayName,
            username: finalSlug,
            category: payload.category,
            bio: payload.bio.trim(),
            country: payload.country,
            city: payload.city.trim(),
            photoUrl: payload.photoUrl || user.photoURL || '',
            websiteUrl: '',
            skills: [],
            experiences: [],
            projects: [],
            testimonials: [],
            availableForHire: true,
            verified: false,
            suspended: false,
            plan: 'free',
            followersCount: 0,
            viewsCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(pubRef, {
            displayName,
            username: finalSlug,
            category: payload.category,
            bio: payload.bio.trim(),
            country: payload.country,
            city: payload.city.trim(),
            photoUrl: payload.photoUrl || existingPub.data()?.photoUrl || '',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `publicProfiles/${uid}`);
      }

      try {
        if (!existingPriv.exists()) {
          await setDoc(privRef, {
            uid,
            firstName: payload.firstName.trim(),
            lastName: payload.lastName.trim(),
            email: user.email || '',
            whatsapp: payload.whatsapp.trim(),
            role: 'member',
            plan: 'free',
            planStatus: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(privRef, {
            firstName: payload.firstName.trim(),
            lastName: payload.lastName.trim(),
            email: user.email || existingPriv.data()?.email || '',
            whatsapp: payload.whatsapp.trim(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/info`);
      }

      await loadUserRecords(user);
      setAuthModalOpen(false);
    },
    [loadUserRecords]
  );

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      await loadUserRecords(auth.currentUser);
    }
  }, [loadUserRecords]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authReady,
        publicProfile,
        privateInfo,
        isAdmin: isAdminFlag,
        needsOnboarding,
        authModalOpen,
        authModalMode,
        openAuthModal,
        closeAuthModal,
        loginWithGoogle,
        logout,
        completeOnboarding,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
