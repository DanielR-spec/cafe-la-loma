import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase, supabaseConfig } from '../lib/supabaseClient';

const AuthContext = createContext();

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(supabaseConfig.configured);
  const [authError, setAuthError] = useState('');
  const [passwordRecovery, setPasswordRecovery] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery'
  );

  useEffect(() => {
    if (!supabase) return undefined;

    supabase.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      setSession(data.session);
    }).catch(error => {
      setAuthError(error.message || 'No fue posible verificar la sesión.');
    }).finally(() => {
      setLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      setAuthError('');
      setLoading(false);
    });

    return () => subscription.subscription.unsubscribe();
  }, []);

  const signIn = async (email, password) => {
    if (!supabase) throw new Error(`Supabase is not configured. Set ${supabaseConfig.missingVariables.join(', ')}.`);
    return supabase.auth.signInWithPassword({ email, password });
  };

  const signUp = async (email, password, fullName) => {
    if (!supabase) throw new Error(`Supabase is not configured. Set ${supabaseConfig.missingVariables.join(', ')}.`);
    return supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } }
    });
  };

  const resetPassword = async email => {
    if (!supabase) throw new Error(`Supabase is not configured. Set ${supabaseConfig.missingVariables.join(', ')}.`);
    return supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin
    });
  };

  const updatePassword = async password => {
    if (!supabase) throw new Error(`Supabase is not configured. Set ${supabaseConfig.missingVariables.join(', ')}.`);
    const result = await supabase.auth.updateUser({ password });
    if (!result.error) {
      window.history.replaceState(null, '', `${window.location.pathname}#/account`);
    }
    return result;
  };

  const cancelPasswordRecovery = () => {
    window.history.replaceState(null, '', `${window.location.pathname}#/account`);
    setPasswordRecovery(false);
  };

  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  };

  return (
    <AuthContext.Provider value={{
      session,
      user: session?.user ?? null,
      loading,
      authError,
      passwordRecovery,
      signIn,
      signUp,
      resetPassword,
      updatePassword,
      cancelPasswordRecovery,
      signOut
    }}>
      {children}
    </AuthContext.Provider>
  );
};
