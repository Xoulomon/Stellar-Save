/**
 * API Documentation Middleware
 * Serves Swagger UI and Redoc interfaces for the OpenAPI specification
 */

import fs from 'fs';
import path from 'path';

import { Router } from 'express';
import yaml from 'js-yaml';
import swaggerUi from 'swagger-ui-express';

import { config } from './config';

const router = Router();

// Docs are enabled by default; can be disabled via validated config
const docsEnabled = config.DOCS_ENABLED;

// Load OpenAPI specification
const openApiPath = path.join(__dirname, '..', 'openapi.yaml');
const openApiSpec = yaml.load(fs.readFileSync(openApiPath, 'utf8')) as object;

// Swagger UI options
const swaggerOptions = {
  explorer: true,
  customCss: '.swagger-ui .topbar { display: none }',
  customSiteTitle: 'Stellar-Save API Documentation',
  swaggerOptions: {
    persistAuthorization: true,
    displayRequestDuration: true,
    filter: true,
    tryItOutEnabled: true,
  },
};

// Serve Swagger UI at /docs
if (docsEnabled) {
  router.use('/docs', swaggerUi.serve);
  router.get('/docs', swaggerUi.setup(openApiSpec, swaggerOptions));
}

// Serve Redoc at /redoc
router.get('/redoc', (_req, res) => {
  if (!docsEnabled) {
    res.status(404).json({ error: 'Documentation is disabled' });
    return;
  }
  res.send(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Stellar-Save API Reference</title>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link href="https://fonts.googleapis.com/css?family=Montserrat:300,400,700|Roboto:300,400,700" rel="stylesheet">
        <style>
          body {
            margin: 0;
            padding: 0;
          }
        </style>
      </head>
      <body>
        <redoc spec-url='/openapi.yaml'></redoc>
        <script src="https://cdn.redoc.ly/redoc/latest/bundles/redoc.standalone.js"></script>
      </body>
    </html>
  `);
});

// Serve raw OpenAPI spec at /openapi.yaml
router.get('/openapi.yaml', (_req, res) => {
  if (!docsEnabled) {
    res.status(404).json({ error: 'Documentation is disabled' });
    return;
  }
  res.setHeader('Content-Type', 'text/yaml');
  res.sendFile(openApiPath);
});

// Serve OpenAPI spec as JSON at /openapi.json
router.get('/openapi.json', (_req, res) => {
  if (!docsEnabled) {
    res.status(404).json({ error: 'Documentation is disabled' });
    return;
  }
  res.json(openApiSpec);
});

export default router;
