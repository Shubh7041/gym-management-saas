import type { User } from "@supabase/supabase-js";

export interface AuthState {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface OwnerSignupInput {
  fullName: string;
  gymName: string;
  email: string;
  password: string;
}
