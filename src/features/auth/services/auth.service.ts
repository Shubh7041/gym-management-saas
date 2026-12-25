import { supabase } from "@/lib/supabase/client";

import type { LoginCredentials, OwnerSignupInput } from "../types/auth.types";

export const authService = {
  async signIn(credentials: LoginCredentials) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: credentials.email,
      password: credentials.password,
    });
    if (error) {
      throw new Error(error.message);
    }

    return data;
  },

  async signUpOwner(input: OwnerSignupInput) {
    const { data, error } = await supabase.auth.signUp({
      email: input.email.trim().toLowerCase(),
      password: input.password,
      options: {
        data: {
          full_name: input.fullName.trim(),
          gym_name: input.gymName.trim(),
        },
        emailRedirectTo: `${window.location.origin}/complete-signup`,
      },
    });

    if (error) {
      throw new Error(error.message);
    }

    return data;
  },

  async completeOwnerSignup(fullName: string, gymName: string) {
    const { data, error } = await supabase.rpc("complete_gym_owner_signup", {
      p_full_name: fullName,
      p_gym_name: gymName,
    });

    if (error) {
      throw new Error(error.message);
    }

    return data as string;
  },

  async signOut() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      throw new Error(error.message);
    }
  },

  async getCurrentUser() {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error) {
      throw new Error(error.message);
    }

    return user;
  },

  async resetPassword(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email);

    if (error) {
      throw new Error(error.message);
    }
  },
};
