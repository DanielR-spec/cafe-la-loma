export const checkoutRequestStorageKey = 'cafe-la-loma-checkout-request';

export const resolveCheckoutError = async (error, getStorage, requestKey) => {
  if (typeof error?.context?.clone === 'function') {
    try {
      const body = await error.context.clone().json();
      const terminalMessages = {
        approved: 'El pago anterior fue confirmado. Revisa tus pedidos antes de iniciar otro pago.',
        rejected: 'El pago anterior fue rechazado. Puedes iniciar un nuevo intento.',
        cancelled: 'El pago anterior fue cancelado. Puedes iniciar un nuevo intento.',
        refunded: 'El pago anterior fue reembolsado. Revisa tus pedidos antes de iniciar otro pago.'
      };
      const message = body?.code === 'checkout_released_unclaimed'
        ? 'El intento anterior fue cancelado antes de enviarse al proveedor. Puedes intentar nuevamente.'
        : body?.code === 'checkout_verified_terminal' &&
            typeof body.paymentStatus === 'string' && Object.hasOwn(terminalMessages, body.paymentStatus)
          ? terminalMessages[body.paymentStatus]
          : null;
      if (error.context.status === 409 && message) {
        const storage = getStorage();
        if (!requestKey || storage.getItem(checkoutRequestStorageKey) !== requestKey) {
          return {
            resetKey: false,
            message: 'No fue posible cerrar de forma segura el intento anterior. Contacta a soporte antes de reintentar.'
          };
        }
        storage.removeItem(checkoutRequestStorageKey);
        if (storage.getItem(checkoutRequestStorageKey) !== null) {
          throw new Error('Checkout key was not removed');
        }
        return {
          resetKey: true,
          message
        };
      }
      if (body?.code === 'unresolved_checkout') {
        return { resetKey: false, message: 'Tu cuenta tiene un intento de pago pendiente o en revisión. Consulta su estado o contacta a soporte antes de iniciar otro pago, incluso desde otro dispositivo.' };
      }
      if (body?.code === 'provider_disabled') {
        return { resetKey: false, message: 'Este proveedor de pago no está disponible.' };
      }
    } catch {
      return { resetKey: false, message: 'No pudimos confirmar el pago. Revisa el estado de tu pedido o contacta a soporte antes de intentarlo de nuevo.' };
    }
  }
  return { resetKey: false, message: 'No pudimos confirmar el pago. Revisa el estado de tu pedido o contacta a soporte antes de intentarlo de nuevo.' };
};
