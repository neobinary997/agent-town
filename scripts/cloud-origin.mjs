// Require an operator-selected Worker. No fallback host, custom path, credentials or redirects.
const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const workersDev = new RegExp('^https://' + label + '[.]' + label + '[.]workers[.]dev/?$')

export function cloudOrigin(value) {
  if (typeof value !== 'string' || !workersDev.test(value))
    throw Error('请将 TOWN_ORIGIN 设为你部署的 Worker HTTPS 地址，不含路径、查询或片段。')
  return new URL(value).origin
}
