import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabaseConfig } from '../lib/supabaseClient';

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
      }
    } catch (error) {
      setMessage(error.message || 'No fue posible completar la solicitud.');
    }
  };

  if (loading) return <main className="page-container"><p>Verificando sesión...</p></main>;

  if (mode === 'recovery-updated') {
    return (
      <main className="page-container checkout-container animate-fade-in">
        <section className="checkout-content glass-panel" style={{ maxWidth: '520px', width: '100%' }}>
          <span className="eyebrow">RECUPERACIÓN</span>
          <h1 className="checkout-title">Contraseña actualizada</h1>
          <p>Tu contraseña se guardó correctamente.</p>
          <button type="button" className="checkout-btn" onClick={cancelPasswordRecovery}>Continuar</button>
        </section>
      </main>
    );
  }

  if (mode === 'recovery' && !user) {
    return (
      <main className="page-container checkout-container animate-fade-in">
        <section className="checkout-content glass-panel" style={{ maxWidth: '520px', width: '100%' }}>
          <span className="eyebrow">RECUPERACIÓN</span>
          <h1 className="checkout-title">Enlace no válido</h1>
          <p role="alert">El enlace de recuperación no es válido o ya venció. Solicita uno nuevo.</p>
          <button type="button" className="category-btn" onClick={cancelPasswordRecovery}>Volver a iniciar sesión</button>
        </section>
      </main>
    );
  }

  if (user && mode !== 'recovery' && mode !== 'recovery-request') {
    const displayName = user.user_metadata?.full_name || user.email?.split('@')[0];
    return (
      <main className="page-container checkout-container animate-fade-in">
        <section className="checkout-content glass-panel">
          <span className="eyebrow">MI CUENTA</span>
          <h1 className="checkout-title">Hola{displayName ? `, ${displayName}` : ''}</h1>
          <p>{user.email}</p>
          <button
            className="checkout-btn"
            style={{ marginTop: '1.5rem' }}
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
          {message && <p className="payment-status" role="alert">{message}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="page-container checkout-container animate-fade-in">
      <section className="checkout-content glass-panel" style={{ maxWidth: '520px', width: '100%' }}>
        <span className="eyebrow">{mode === 'recovery' ? 'RECUPERACIÓN' : 'CLIENTES'}</span>
        <h1 className="checkout-title">
          {mode === 'signin' ? 'Iniciar sesión'
            : mode === 'signup' ? 'Crear cuenta'
              : mode === 'recovery-request' ? 'Recuperar contraseña'
                : 'Establecer contraseña nueva'}
        </h1>
        {!supabaseConfig.configured && (
          <p className="payment-status">
            Las cuentas no están configuradas. Esta vista estará disponible cuando se conecten Supabase y las variables públicas del proyecto.
          </p>
        )}
        <form onSubmit={submit} style={{ display: 'grid', gap: '1rem' }}>
          {mode === 'signup' && (
            <input className="form-input" aria-label="Nombre completo" placeholder="Nombre completo" value={fullName} onChange={event => setFullName(event.target.value)} required />
          )}
          {mode !== 'recovery' && (
            <input className="form-input" type="email" aria-label="Correo electrónico" placeholder="Correo electrónico" value={email} onChange={event => setEmail(event.target.value)} required />
          )}
          {mode !== 'recovery-request' && (
            <input
              className="form-input"
              type="password"
              aria-label={mode === 'recovery' ? 'Nueva contraseña' : 'Contraseña'}
              placeholder={mode === 'recovery' ? 'Nueva contraseña' : 'Contraseña'}
              minLength={6}
              value={password}
              onChange={event => setPassword(event.target.value)}
              required
            />
          )}
          <button className="checkout-btn" type="submit" disabled={!supabaseConfig.configured}>
            {mode === 'signin' ? 'Entrar'
              : mode === 'signup' ? 'Registrarme'
                : mode === 'recovery-request' ? 'Enviar enlace'
                  : 'Guardar contraseña'}
          </button>
        </form>
        {(message || authError) && <p className="payment-status" role={authError ? 'alert' : 'status'}>{message || authError}</p>}
        {mode === 'signin' && (
          <>
            <button type="button" className="category-btn" style={{ marginTop: '1rem' }} onClick={() => { setMessage(''); setMode('recovery-request'); }}>
              ¿Olvidaste tu contraseña?
            </button>
            <button type="button" className="category-btn" style={{ marginTop: '.5rem' }} onClick={() => { setMessage(''); setMode('signup'); }}>
              Crear una cuenta nueva
            </button>
          </>
        )}
        {(mode === 'signup' || mode === 'recovery-request') && (
          <button type="button" className="category-btn" style={{ marginTop: '1rem' }} onClick={() => { setMessage(''); setMode('signin'); }}>
            Ya tengo una cuenta
          </button>
        )}
        {mode === 'recovery' && user && (
          <button type="button" className="category-btn" style={{ marginTop: '1rem' }} onClick={cancelPasswordRecovery}>
            Cancelar
          </button>
        )}
      </section>
    </main>
  );
};

export default Account;
