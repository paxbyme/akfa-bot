const upstream = 'https://hisobcha-kunlik-daftar.markusxonn.chatgpt.site';

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || '';
    if (!/^(?:[a-z-]+|attachment\/[0-9]+)$/i.test(action)) {
      return new Response(null, {status: 404});
    }
    if (request.method === 'POST' && request.headers.get('origin') !== url.origin) {
      return Response.json({error: 'So‘rov rad etildi'}, {status: 403});
    }
    const headers = new Headers({Origin: upstream});
    for (const name of ['cookie', 'content-type']) {
      if (request.headers.has(name)) headers.set(name, request.headers.get(name));
    }
    const response = await fetch(upstream + '/api/' + action, {
      method: request.method, headers, redirect: 'manual',
      body: request.method === 'POST' ? request.body : undefined, duplex: 'half'
    });
    const outgoing = new Headers({'Cache-Control': 'no-store'});
    for (const name of ['content-type','content-disposition']) {
      if (response.headers.has(name)) outgoing.set(name, response.headers.get(name));
    }
    for (const cookie of response.headers.getSetCookie()) {
      if (cookie.startsWith('__Host-hisobcha=')) outgoing.append('set-cookie', cookie);
    }
    return new Response(response.body, {status: response.status, headers: outgoing});
  }
};
