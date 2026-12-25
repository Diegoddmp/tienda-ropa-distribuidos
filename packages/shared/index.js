// @tienda/shared: lo que antes estaba copiado en services/*/lib/.
// Agrupado por responsabilidad; cada servicio importa solo lo que necesita:
//   const { AppError, TransactionManager } = require('@tienda/shared');
module.exports = {
    // errores
    ...require('./src/errors/AppError'),
    ...require('./src/errors/errorHandler'),
    // logs y correlación
    ...require('./src/logging/createLogger'),
    ...require('./src/logging/httpLogger'),
    ...require('./src/logging/routeLabels'),
    ...require('./src/context/requestContext'),
    // seguridad
    ...require('./src/security/permissions'),
    ...require('./src/security/tokens'),
    ...require('./src/security/SessionChecker'),
    ...require('./src/security/authMiddleware'),
    // comunicación entre servicios
    ...require('./src/internal/internalAuth'),
    ...require('./src/internal/InternalHttpClient'),
    // base de datos
    ...require('./src/database/createPool'),
    ...require('./src/database/migrator'),
    ...require('./src/database/TransactionManager'),
    // http y validación
    ...require('./src/http/health'),
    ...require('./src/http/startService'),
    ...require('./src/validation/ids'),
    ...require('./src/events/eventBus')
};
