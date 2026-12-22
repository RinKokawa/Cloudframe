if (location.search === '?studio') document.querySelector('#back').hidden = false
SwaggerUIBundle({
  dom_id: '#swagger-ui',
  url: '/openapi.json',
  validatorUrl: null,
  queryConfigEnabled: false,
  deepLinking: true,
  displayRequestDuration: true,
  displayOperationId: true,
  filter: true,
  defaultModelsExpandDepth: -1,
  persistAuthorization: false,
  docExpansion: 'list',
  requestInterceptor(req) {
    if (new URL(req.url, location.href).origin !== location.origin) throw Error('仅限本机云帧服务')
    req.credentials = 'omit'
    req.headers['X-Cloudframe-Client'] = 'swagger'
    if (
      req.method === 'POST' &&
      !req.url.endsWith('/history/diff') &&
      !confirm('将操作本机工程，请核对目标和参数。继续执行？')
    )
      throw Error('已取消')
    return req
  },
})
