// Reglas de negocio del catálogo (validación de productos, variantes y categorías).
// Funciones puras: no conocen Express ni SQL, así que se reutilizan y se prueban aisladas.
const { AppError, idEnteroValido } = require('@tienda/shared');

const TALLAS = Object.freeze(['XS', 'S', 'M', 'L', 'XL', 'UNICA']);
// Público al que va dirigida la prenda (la categoría indica el tipo de prenda).
const PUBLICOS = Object.freeze(['hombre', 'mujer', 'ninos', 'unisex']);
const MAX_STOCK = 2147483647;
const largo = (texto) => [...texto].length;

// Devuelve el mensaje del primer dato inválido del producto, o null si es válido.
function errorDeProducto(datos) {
    if (!idEnteroValido(datos.categoria_id)) {
        return 'La categoría es inválida';
    }
    if (typeof datos.nombre !== 'string' || datos.nombre.trim() === '') {
        return 'El nombre es obligatorio';
    }
    if (largo(datos.nombre.trim()) > 120) {
        return 'El nombre no puede superar 120 caracteres';
    }
    if (datos.publico != null && !PUBLICOS.includes(datos.publico)) {
        return 'El público debe ser hombre, mujer, ninos o unisex';
    }
    if (datos.descripcion != null &&
        (typeof datos.descripcion !== 'string' || largo(datos.descripcion) > 1000)) {
        return 'La descripción debe ser un texto de hasta 1000 caracteres';
    }
    if (datos.imagen_url != null &&
        (typeof datos.imagen_url !== 'string' || largo(datos.imagen_url) > 800)) {
        return 'La URL de imagen debe ser un texto de hasta 800 caracteres';
    }
    if ((typeof datos.precio !== 'number' && typeof datos.precio !== 'string') ||
        !Number.isFinite(Number(datos.precio)) || Number(datos.precio) <= 0) {
        return 'El precio debe ser mayor a cero';
    }
    if (Number(datos.precio) < 0.005 || Number(datos.precio) >= 99999999.995) {
        return 'El precio está fuera del rango permitido';
    }
    return null;
}

// Datos generales del producto listos para guardar (lanza AppError 400 si no son válidos).
function datosProducto(body) {
    const error = errorDeProducto(body);
    if (error) throw new AppError(400, error);
    const { categoria_id, nombre, descripcion, precio, imagen_url, publico } = body;
    return {
        categoriaId: categoria_id,
        nombre: nombre.trim(),
        descripcion: descripcion || '',
        precio,
        imagenUrl: imagen_url || null,
        publico: publico || 'unisex'
    };
}

// Variantes iniciales de un producto nuevo: 1..100, sin combinaciones talla/color repetidas.
function variantesIniciales(variantes) {
    if (!Array.isArray(variantes) || variantes.length === 0 || variantes.length > 100) {
        throw new AppError(400, 'Debe incluir entre 1 y 100 variantes');
    }
    const combinaciones = new Set();
    for (const v of variantes) {
        if (!v || !TALLAS.includes(v.talla) ||
            typeof v.color !== 'string' || !v.color.trim() ||
            !Number.isInteger(v.stock) || v.stock < 0 || v.stock > MAX_STOCK) {
            throw new AppError(400, 'Variante inválida');
        }
        if (largo(v.color.trim()) > 50) {
            throw new AppError(400, 'El color no puede superar 50 caracteres');
        }
        const clave = `${v.talla}:${v.color.trim().toLowerCase()}`;
        if (combinaciones.has(clave)) throw new AppError(400, 'Existen variantes repetidas');
        combinaciones.add(clave);
    }
    return variantes.map((v) => ({ talla: v.talla, color: v.color.trim(), stock: v.stock }));
}

// Talla, color y SKU de una variante suelta.
function datosVariante(body) {
    const { talla, color, sku = null } = body;
    if (!TALLAS.includes(talla) || typeof color !== 'string' || !color.trim() || largo(color.trim()) > 50 ||
        (sku !== null && (typeof sku !== 'string' || !sku.trim() || largo(sku.trim()) > 80))) {
        throw new AppError(400, 'Talla, color o SKU inválidos');
    }
    return { talla, color: color.trim(), sku: sku?.trim() ?? null };
}

function stockInicialValido(stock) {
    return Number.isInteger(stock) && stock >= 0 && stock <= MAX_STOCK;
}

function datosCategoria(body = {}) {
    const { nombre, descripcion = '' } = body;
    if (typeof nombre !== 'string' || !nombre.trim() || largo(nombre.trim()) > 80 ||
        typeof descripcion !== 'string' || largo(descripcion) > 1000) {
        throw new AppError(400, 'Nombre o descripción de categoría inválidos');
    }
    return { nombre: nombre.trim(), descripcion: descripcion.trim() };
}

module.exports = {
    TALLAS, PUBLICOS, datosProducto, variantesIniciales, datosVariante, stockInicialValido, datosCategoria
};
