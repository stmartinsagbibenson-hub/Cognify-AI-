import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiRequest, postJson } from "../api/client";

export interface BillingSummary {
  plan: string;
  usageUsed: number;
  usageLimit: number | null;
  usageRemaining: number | null;
  usageResetAt: string;
  subscriptionStatus: string;
  subscriptionStartedAt: string | null;
  subscriptionExpiresAt: string | null;
  cancelAtPeriodEnd: boolean;
  suspended: boolean;
  suspensionReason: string | null;
  isAdmin: boolean;
}

export type AccountCategory = "individual" | "business" | "school";

export interface OrganizationProfile {
  accountCategory: "business" | "school";
  name: string;
  email: string;
  type: string;
  location: string | null;
  website: string | null;
  contactPhone: string;
  sizeCount: number | null;
  staffCount: number | null;
  intendedLearners: number | null;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  level: string;
  subjects: string[];
  mustChangePassword: boolean;
  accountType: "individual" | "school_admin" | "school_student";
  accountCategory: AccountCategory;
  organization: OrganizationProfile | null;
  school: { role: "admin" | "student"; workspaceId: string; schoolName: string } | null;
  billing: BillingSummary;
}

export interface AuthProviders {
  google: boolean;
  apple: boolean;
  phone: boolean;
}

interface AuthContextValue {
  ready: boolean;
  profile: UserProfile | null;
  providers: AuthProviders;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: {
    name: string;
    email: string;
    password: string;
    accountCategory: AccountCategory;
    organization?: {
      organizationName: string;
      organizationEmail: string;
      organizationType: string;
      location: string;
      website: string;
      contactPhone: string;
      sizeCount: number;
      staffCount?: number;
      intendedLearners: number;
    };
  }) => Promise<{ email: string; verificationEmailStatus: string }>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  verifyEmail: (token: string) => Promise<void>;
  resendVerification: (email: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  resetPassword: (token: string, password: string) => Promise<void>;
  changeTemporaryPassword: (newPassword: string) => Promise<void>;
  sendPhoneCode: (phone: string) => Promise<{ phone: string }>;
  verifyPhoneCode: (input: { phone: string; code: string; name?: string }) => Promise<void>;
  updateProfile: (input: { name: string; level: string; subjects: string[] }) => Promise<void>;
  updateBilling: (billing: BillingSummary) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface SessionResponse { profile: UserProfile | null }
interface ProvidersResponse extends AuthProviders {}
interface ProfileResponse { profile: UserProfile }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [providers, setProviders] = useState<AuthProviders>({ google: false, apple: false, phone: false });
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    const [session, availableProviders] = await Promise.all([
      apiRequest<SessionResponse>("/api/auth/session"),
      apiRequest<ProvidersResponse>("/api/auth/providers"),
    ]);
    setProfile(session.profile);
    setProviders(availableProviders);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<SessionResponse>("/api/auth/session"),
      apiRequest<ProvidersResponse>("/api/auth/providers"),
    ]).then(([session, availableProviders]) => {
      if (!active) return;
      setProfile(session.profile);
      setProviders(availableProviders);
    }).catch(() => {
      if (active) setProfile(null);
    }).finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await postJson<ProfileResponse>("/api/auth/login", { email, password });
    setProfile(result.profile);
  }, []);

  const signUp = useCallback(async (input: Parameters<AuthContextValue["signUp"]>[0]) => {
    const result = await postJson<{ email: string; verificationEmailStatus: string }>("/api/auth/signup", input);
    return result;
  }, []);

  const signOut = useCallback(async () => {
    await postJson("/api/auth/logout", {});
    setProfile(null);
  }, []);

  const verifyEmail = useCallback(async (token: string) => {
    await postJson("/api/auth/verify-email", { token });
  }, []);

  const resendVerification = useCallback(async (email: string) => {
    await postJson("/api/auth/resend-verification", { email });
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    await postJson("/api/auth/request-password-reset", { email });
  }, []);

  const resetPassword = useCallback(async (token: string, password: string) => {
    await postJson("/api/auth/reset-password", { token, password });
  }, []);

  const changeTemporaryPassword = useCallback(async (newPassword: string) => {
    const result = await postJson<ProfileResponse>("/api/auth/change-temporary-password", { newPassword });
    setProfile(result.profile);
  }, []);

  const sendPhoneCode = useCallback(async (phone: string) => {
    return await postJson<{ phone: string }>("/api/auth/phone/send", { phone });
  }, []);

  const verifyPhoneCode = useCallback(async (input: { phone: string; code: string; name?: string }) => {
    const result = await postJson<ProfileResponse>("/api/auth/phone/verify", input);
    setProfile(result.profile);
  }, []);

  const updateProfile = useCallback(async (input: { name: string; level: string; subjects: string[] }) => {
    const result = await postJson<ProfileResponse>("/api/profile", input);
    setProfile(result.profile);
  }, []);

  const updateBilling = useCallback((billing: BillingSummary) => {
    setProfile((current) => current ? { ...current, billing: { ...current.billing, ...billing } } : current);
  }, []);

  const value = useMemo(() => ({
    ready, profile, providers, signIn, signUp, signOut, refresh, verifyEmail,
    resendVerification, requestPasswordReset, resetPassword, changeTemporaryPassword,
    sendPhoneCode, verifyPhoneCode, updateProfile, updateBilling,
  }), [ready, profile, providers, signIn, signUp, signOut, refresh, verifyEmail,
    resendVerification, requestPasswordReset, resetPassword, changeTemporaryPassword,
    sendPhoneCode, verifyPhoneCode, updateProfile, updateBilling]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
