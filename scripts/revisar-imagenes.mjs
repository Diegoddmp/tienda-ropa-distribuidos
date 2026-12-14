// Revisa las URL de imagen de los productos y, si se pide, corrige las rotas.
// Se ejecuta desde tu máquina contra el Gateway (no necesita acceso directo a PostgreSQL).
//
//   node scripts/revisar-imagenes.mjs                       → solo informa
//   node scripts/revisar-imagenes.mjs --corregir            → deja sin imagen (NULL) las rotas;
//                                                             la tienda muestra «Fotografía no disponible»
//   node scripts/revisar-imagenes.mjs --corregir --reemplazos docs/imagenes.json
//        → usa la URL nueva del archivo { "<id producto>": "https://..." } y deja NULL el resto
//
// Para corregir se necesita un administrador: IMG_ADMIN_CORREO e IMG_ADMIN_PASSWORD
// (por defecto admin@tienda.test / Admin12345). API base: IMG_API (http://localhost:3000/api).
import { readFileSync } from 'node:fs';

const API = process.env.IMG_API || 'http://localhost:3000/api';
const args = process.argv.slice(2);
const corregir = args.includes('--corregir');
const archivoReemplazos = args[args.indexOf('--reemplazos') + 1];
const reemplazos = args.includes('--reemplazos') ? JSON.parse(readFileSync(archivoReemplazos, 'utf8')) : {};

// Una imagen es válida si responde 2xx con un Content-Type de imagen.
async function revisarUrl(url) {
    if (!/^https?:\/\//i.test(url)) return 'no es una URL http(s)';
    try {
        const response = await fetch(url, {
            redirect: 'follow',
            signal: AbortSignal.timeout(8000),
            headers: { 'User-Agent': 'Mozilla/5.0 (revision de imagenes de la tienda)' }
        });
        await response.body?.cancel();
        if (!response.ok) return `HTTP ${response.status}`;
        const tipo = response.headers.get('content-type') || '';
        if (!tipo.startsWith('image/')) return `no es una imagen (${tipo.split(';')[0] || 'sin tipo'})`;
        return null;
    } catch (error) {
        return error.name === 'TimeoutError' ? 'no respondió en 8 s' : 'no se pudo conectar';
    }
}

const productos = await (await fetch(`${API}/productos`)).json();
const rotas = [];
let sinImagen = 0;

for (const producto of productos) {
    if (!producto.imagen_url) { sinImagen++; continue; }
    const problema = await revisarUrl(producto.imagen_url);
    if (problema) {
        rotas.push({ ...producto, problema });
        console.log(`✖ #${producto.id} ${producto.nombre}: ${problema}\n    ${producto.imagen_url}`);
    } else {
        console.log(`✔ #${producto.id} ${producto.nombre}`);
    }
}

console.log(`\n${productos.length} productos · ${rotas.length} imágenes rotas · ${sinImagen} sin imagen`);

if (!corregir || rotas.length === 0) {
    if (rotas.length) console.log('Ejecuta con --corregir para arreglarlas.');
    process.exit(0);
}

const login = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        correo: process.env.IMG_ADMIN_CORREO || 'admin@tienda.test',
        password: process.env.IMG_ADMIN_PASSWORD || 'Admin12345'
    })
});
if (!login.ok) {
    console.error('No se pudo iniciar sesión como administrador.');
    process.exit(1);
}
const { token } = await login.json();

for (const producto of rotas) {
    let nueva = reemplazos[producto.id] ?? null;
    if (nueva && await revisarUrl(nueva)) {
        console.log(`! #${producto.id}: la URL de reemplazo tampoco funciona; se deja sin imagen.`);
        nueva = null;
    }
    const response = await fetch(`${API}/productos/${producto.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
            categoria_id: producto.categoria_id,
            nombre: producto.nombre,
            descripcion: producto.descripcion,
            precio: producto.precio,
            imagen_url: nueva
        })
    });
    console.log(`${response.ok ? '✔' : '✖'} #${producto.id} → ${nueva ?? 'sin imagen'} (HTTP ${response.status})`);
}
