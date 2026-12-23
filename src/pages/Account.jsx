import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabaseConfig } from '../lib/supabaseClient';
import { fetchIsAdmin } from '../lib/marketplace';
import './Account.css';

const errorMessages = {
  over_email_send_rate_limit: 'Se alcanzó el límite de correos por hora. Intenta de nuevo más tarde.',
  same_password: 'La contraseña nueva debe ser diferente de la anterior.',
  invalid_credentials: 'El correo o la contraseña no son correctos.'
};

const Account = () => {
  const {
    user,
    loading,
    authError,
    passwordRecovery,
    signIn,
    signUp,
    resetPassword,
    updatePassword,
    cancelPasswordRecovery,
    signOut
  } = useAuth();
  const [mode, setMode] = useState(passwordRecovery ? 'recovery' : 'signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  // Set by links that send a visitor here, and by used or expired email links.
  const [{ next, linkExpired }] = useState(() => {
    const query = new URLSearchParams(window.location.hash.split('?')[1]);
    return { next: query.get('next'), linkExpired: query.get('link') === 'expired' };
  });

  const [adminId, setAdminId] = useState(null);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    fetchIsAdmin(userId)
      .then(isAdmin => {
        if (active && isAdmin) setAdminId(userId);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    if (passwordRecovery && mode !== 'recovery-updated') setMode('recovery');
  }, [passwordRecovery, mode]);

  const submit = async event => {
    event.preventDefault();
    setMessage('');
    try {
      if (mode === 'recovery-request') {
        const { error } = await resetPassword(email);
        if (error) throw error;
        setMessage('Si existe una cuenta con ese correo, recibirás un enlace para restablecer la contraseña.');
        return;
      }
      if (mode === 'recovery') {
        if (!user) throw new Error('El enlace de recuperación no es válido o ya venció.');
        const { error } = await updatePassword(password);
        if (error) throw error;
        setMode('recovery-updated');
        setPassword('');
        return;
      }

      const result = mode === 'signin'
        ? await signIn(email, password)
        : await signUp(email, password, fullName);
      if (result.error) throw result.error;
      if (mode === 'signup' && !result.data.session) {
        setMessage('Revisa tu correo para confirmar la cuenta.');
      } else if (next === 'checkout') {
        window.location.hash = '#/checkout';
      } else if (next === 'favorites') {
        window.location.hash = '#/?tab=favorites';
      }
    } catch (error) {
      setMessage(errorMessages[error.code] || error.message || 'No fue posible completar la solicitud.');
    }
  };

  if (loading) return <main className="page-container account-page"><p role="status">Verificando sesión…</p></main>;

  if (mode === 'recovery-updated') {
    return (
      <main className="page-container account-page">
        <section className="account-panel">
          <span className="eyebrow">RECUPERACIÓN</span>
          <h1 className="account-title">Contraseña actualizada</h1>
          <p>Tu contraseña se guardó correctamente.</p>
          <button type="button" className="button-primary account-submit" onClick={cancelPasswordRecovery}>Continuar</button>
        </section>
      </main>
    );
  }

  if (mode === 'recovery' && !user) {
    return (
      <main className="page-container account-page">
        <section className="account-panel">
          <span className="eyebrow">RECUPERACIÓN</span>
          <h1 className="account-title">Enlace no válido</h1>
          <p role="alert">El enlace de recuperación no es válido o ya venció. Solicita uno nuevo.</p>
          <button type="button" className="account-secondary" onClick={cancelPasswordRecovery}>Volver a iniciar sesión</button>
        </section>
      </main>
    );
  }

  if (user && mode !== 'recovery' && mode !== 'recovery-request') {
    const displayName = user.user_metadata?.full_name || user.email?.split('@')[0];
    return (
      <main className="page-container account-page">
        <section className="account-panel">
          <span className="eyebrow">MI CUENTA</span>
          <h1 className="account-title">Hola{displayName ? `, ${displayName}` : ''}</h1>
          <p className="account-email">{user.email}</p>
          {adminId === user.id && <p><a href="#/admin" className="account-secondary">Administrar pedidos</a></p>}
          {linkExpired && (
            <p className="account-notice" role="alert">El enlace del correo no es válido o ya venció. Tu sesión sigue abierta.</p>
          )}
          <button
            className="button-primary account-submit"
            onClick={async () => {
              setMessage('');
              try {
                await signOut();
              } catch (error) {
                setMessage(error.message || 'No fue posible cerrar la sesión.');
              }
            }}
          >
            Cerrar sesión
          </button>
          {message && <p className="account-feedback" role="alert">{message}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="page-container account-page">
      <section className="account-panel">
        <span className="eyebrow">{mode === 'recovery' ? 'RECUPERACIÓN' : 'CLIENTES'}</span>
        <h1 className="account-title">
          {mode === 'signin' ? 'Iniciar sesión'
            : mode === 'signup' ? 'Crear cuenta'
              : mode === 'recovery-request' ? 'Recuperar contraseña'
                : 'Establecer contraseña nueva'}
        </h1>
        {!supabaseConfig.configured && (
          <p className="account-notice">
            Las cuentas no están configuradas. Esta vista estará disponible cuando se conecten Supabase y las variables públicas del proyecto.
          </p>
        )}
        {linkExpired && mode === 'signin' && !message && (
          <p className="account-notice" role="alert">
            El enlace del correo no es válido o ya venció. Si querías cambiar tu contraseña, pide uno nuevo en «¿Olvidaste tu contraseña?».
          </p>
        )}
        <form onSubmit={submit} className="account-form">
          {mode === 'signup' && (
            <label className="account-field">
              <span>Nombre completo</span>
              <input className="form-input" autoComplete="name" value={fullName} onChange={event => setFullName(event.target.value)} required />
            </label>
          )}
          {mode !== 'recovery' && (
            <label className="account-field">
              <span>Correo electrónico</span>
              <input className="form-input" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required />
            </label>
          )}
          {mode !== 'recovery-request' && (
            <label className="account-field">
              <span>{mode === 'recovery' ? 'Nueva contraseña' : 'Contraseña'}</span>
              <input
                className="form-input"
                type="password"
                autoComplete={mode === 'recovery' || mode === 'signup' ? 'new-password' : 'current-password'}
                minLength={6}
                value={password}
                onChange={event => setPassword(event.target.value)}
                required
              />
            </label>
          )}
          <button className="button-primary account-submit" type="submit" disabled={!supabaseConfig.configured}>
            {mode === 'signin' ? 'Entrar'
              : mode === 'signup' ? 'Registrarme'
                : mode === 'recovery-request' ? 'Enviar enlace'
                  : 'Guardar contraseña'}
          </button>
        </form>
        {(message || authError) && <p className="account-feedback" role={authError ? 'alert' : 'status'}>{message || authError}</p>}
        {mode === 'signin' && (
          <>
            <button type="button" className="account-secondary" onClick={() => { setMessage(''); setMode('recovery-request'); }}>
              ¿Olvidaste tu contraseña?
            </button>
            <button type="button" className="account-secondary" onClick={() => { setMessage(''); setMode('signup'); }}>
              Crear una cuenta nueva
            </button>
          </>
        )}
        {(mode === 'signup' || mode === 'recovery-request') && (
          <button type="button" className="account-secondary" onClick={() => { setMessage(''); setMode('signin'); }}>
            Ya tengo una cuenta
          </button>
        )}
        {mode === 'recovery' && user && (
          <button type="button" className="account-secondary" onClick={cancelPasswordRecovery}>
            Cancelar
          </button>
        )}
      </section>
    </main>
  );
};

export default Account;
