import CampoPago from './CampoPago';

// Campo ligado a la tarjeta visual: al enfocarlo se resalta en ella (el CVV la gira) y al salir se valida.
export default function CampoTarjeta({ campo, form, cambiar, enfocar, salir, ...props }) {
  return (
    <CampoPago {...props} value={form[campo]} onChange={(event) => cambiar(campo, event.target.value)}
      onFocus={() => enfocar(campo)} onBlur={() => salir(campo)} />
  );
}
