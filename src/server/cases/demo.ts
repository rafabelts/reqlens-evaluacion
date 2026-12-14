// UI fixtures only. These are not outputs from either experimental model.
export const caseDemoRequirements: Record<string, string[]> = {
  'CASE-001': [
    'El sistema deberá permitir que los clientes creen una cuenta en la aplicación móvil.',
    'Cuando se registre una compra en un negocio afiliado, el sistema deberá registrar la recompensa monetaria correspondiente.',
    'Cuando un cliente utilice sus recompensas para pagar en un negocio participante, el sistema deberá registrar el monto utilizado y actualizar su saldo.',
    'El sistema deberá permitir que cada cliente consulte su saldo y el historial de recompensas recibidas y utilizadas.',
    'El sistema deberá permitir registrar los negocios participantes y sus promociones.',
    'El sistema deberá permitir que los clientes consulten los descuentos y beneficios de los negocios afiliados.',
    'El sistema deberá conservar la trazabilidad de cada transacción de recompensas.',
  ],
  'CASE-002': [
    'El sistema deberá permitir crear una cuenta e iniciar sesión.',
    'El sistema deberá permitir buscar vuelos entre ciudades por horario y precio.',
    'Cuando un cliente consulte un vuelo, el sistema deberá mostrar la disponibilidad de asientos.',
    'Si un vuelo del día presenta un retraso, el sistema deberá mostrarlo al consultar su información.',
    'El sistema deberá permitir filtrar vuelos por fecha, horario, tipo de asiento, aerolínea y vuelos directos.',
    'Cuando un cliente reserve un viaje, el sistema deberá conservar la fecha, el horario y el precio de los vuelos seleccionados.',
    'El sistema deberá permitir reservas con conexiones para uno o varios pasajeros y seleccionar asientos disponibles.',
    'El sistema deberá permitir pagar los boletos con una tarjeta de crédito asociada o proporcionada durante la compra.',
    'Cuando se complete el pago, el sistema deberá ofrecer recibir los boletos o recogerlos en el aeropuerto.',
    'El sistema deberá permitir consultar, modificar y cancelar la cuenta del cliente.',
  ],
  'CASE-003': [
    'El sistema deberá permitir que la persona encargada consulte las existencias de cada producto.',
    'El sistema deberá permitir buscar productos por temporada, tipo de artículo y talla cuando corresponda.',
    'Cuando se reciba mercancía, el sistema deberá registrar el producto, la cantidad y la fecha de entrada.',
    'El sistema deberá permitir registrar opcionalmente el precio de compra de cada pieza recibida.',
    'Cuando se venda o retire mercancía, el sistema deberá registrar el producto, la cantidad, la fecha y el motivo de salida.',
    'Cuando se registre una venta, el sistema deberá conservar el precio de venta.',
    'Si la cantidad de una venta supera la existencia disponible, el sistema deberá impedir su registro.',
    'El sistema deberá conservar el historial de entradas y salidas de cada producto.',
  ],
};
