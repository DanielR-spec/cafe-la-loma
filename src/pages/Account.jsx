import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabaseConfig } from '../lib/supabaseClient';

const Account = () => {
  const { user, loading, signIn, signUp, signOut } = useAuth();
  const [mode, setMode] = useState('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');

  const submit = async event => {
    event.preventDefault();
    setMessage('');
    try {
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

  if (user) {
    return (
      <main className="page-container checkout-container animate-fade-in">
        <section className="checkout-content glass-panel">
          <span className="eyebrow">MI CUENTA</span>
          <h1 className="checkout-title">Hola{fullName ? `, ${fullName}` : ''}</h1>
          <p>{user.email}</p>
          <button className="checkout-btn" style={{ marginTop: '1.5rem' }} onClick={signOut}>Cerrar sesión</button>
        </section>
      </main>
    );
  }

  return (
    <main className="page-container checkout-container animate-fade-in">
      <section className="checkout-content glass-panel" style={{ maxWidth: '520px', width: '100%' }}>
        <span className="eyebrow">CLIENTES</span>
        <h1 className="checkout-title">{mode === 'signin' ? 'Iniciar sesión' : 'Crear cuenta'}</h1>
        {!supabaseConfig.configured && (
          <p className="payment-status">
            Las cuentas no están configuradas. Esta vista estará disponible cuando se conecten Supabase y las variables públicas del proyecto.
          </p>
        )}
        <form onSubmit={submit} style={{ display: 'grid', gap: '1rem' }}>
          {mode === 'signup' && (
            <input className="form-input" aria-label="Nombre completo" placeholder="Nombre completo" value={fullName} onChange={event => setFullName(event.target.value)} required />
          )}
          <input className="form-input" type="email" aria-label="Correo electrónico" placeholder="Correo electrónico" value={email} onChange={event => setEmail(event.target.value)} required />
          <input className="form-input" type="password" aria-label="Contraseña" placeholder="Contraseña" minLength={6} value={password} onChange={event => setPassword(event.target.value)} required />
          <button className="checkout-btn" type="submit" disabled={!supabaseConfig.configured}>{mode === 'signin' ? 'Entrar' : 'Registrarme'}</button>
        </form>
        {message && <p className="payment-status" role="status">{message}</p>}
        <button type="button" className="category-btn" style={{ marginTop: '1rem' }} onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
          {mode === 'signin' ? 'Crear una cuenta nueva' : 'Ya tengo una cuenta'}
        </button>
      </section>
    </main>
  );
};

export default Account;
