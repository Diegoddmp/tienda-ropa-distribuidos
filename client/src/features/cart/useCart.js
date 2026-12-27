import { useEffect, useState } from 'react';

// La bolsa se conserva en sessionStorage: sobrevive a recargar la página y al paso por
// el inicio de sesión antes de pagar, pero no queda guardada al cerrar el navegador.
const CLAVE = 'tienda.bolsa';

function leerBolsa() {
  try {
    const datos = JSON.parse(window.sessionStorage.getItem(CLAVE));
    if (!Array.isArray(datos)) return [];
    return datos.filter((item) => Number.isInteger(item?.variante_id) && Number.isInteger(item?.quantity) && item.quantity > 0
      && Number.isFinite(item.price) && typeof item.name === 'string').slice(0, 25);
  } catch {
    return [];
  }
}

export function useCart() {
  const [cart, setCart] = useState(leerBolsa);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(CLAVE, JSON.stringify(cart));
    } catch {
      // Sin almacenamiento: la bolsa vive solo en memoria.
    }
  }, [cart]);

  const addToCart = (product, selectedVariant) => {
    if (!selectedVariant) {
      alert('Por favor selecciona una variante disponible antes de agregar a la bolsa.');
      return;
    }

    const varianteId = Number(selectedVariant.variante_id ?? selectedVariant.id);
    const stockDisponible = Number(selectedVariant.stock ?? 0);

    if (!varianteId || stockDisponible <= 0) {
      alert('Esta variante no tiene stock disponible.');
      return;
    }

    const precioUnitario = Number(product.precio ?? product.price ?? 0);
    const nombreProducto = product.nombre || product.name || 'Prenda';
    const talla = selectedVariant.talla || selectedVariant.size || 'UNICA';
    const color = selectedVariant.color || '';

    setCart((prevCart) => {
      const itemIndex = prevCart.findIndex(
        (item) => item.variante_id === varianteId
      );

      if (itemIndex > -1) {
        const item = prevCart[itemIndex];
        if (item.quantity >= stockDisponible) {
          alert(
            `Stock máximo alcanzado (${stockDisponible} unidades) para ${nombreProducto} (${talla}${color ? ' · ' + color : ''}).`
          );
          return prevCart;
        }

        const updated = [...prevCart];
        const nuevaCantidad = item.quantity + 1;
        updated[itemIndex] = {
          ...item,
          stock: stockDisponible,
          quantity: nuevaCantidad,
          subtotal: nuevaCantidad * item.price,
        };
        return updated;
      }

      return [
        ...prevCart,
        {
          variante_id: varianteId,
          id: product.id,
          name: nombreProducto,
          image: typeof product.imagen_url === 'string' ? product.imagen_url : null,
          price: precioUnitario,
          size: talla,
          color,
          stock: stockDisponible,
          quantity: 1,
          subtotal: precioUnitario,
        },
      ];
    });
  };

  const updateQuantity = (varianteId, newQuantity) => {
    if (newQuantity <= 0) {
      removeFromCart(varianteId);
      return;
    }

    setCart((prevCart) =>
      prevCart.map((item) => {
        if (item.variante_id === varianteId) {
          const validQty = Math.min(newQuantity, item.stock);
          return {
            ...item,
            quantity: validQty,
            subtotal: validQty * item.price,
          };
        }
        return item;
      })
    );
  };

  const removeFromCart = (varianteId) => {
    setCart((prevCart) =>
      prevCart.filter((item) => item.variante_id !== varianteId)
    );
  };

  const clearCart = () => setCart([]);

  const totalAmount = cart.reduce((acc, item) => acc + item.subtotal, 0);
  const totalItemsCount = cart.reduce((acc, item) => acc + item.quantity, 0);

  return {
    cart,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    totalAmount,
    totalItemsCount,
  };
}
