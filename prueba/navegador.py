import asyncio,json
from playwright.async_api import async_playwright
B='http://localhost:8899/'
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-proxy-server']); errs=[]
    async def ses(mail,shot=None):
      c=await b.new_context(viewport={'width':1280,'height':850}); pg=await c.new_page()
      pg.on('pageerror',lambda e:errs.append(mail+': '+str(e)))
      await pg.goto(B); await pg.wait_for_selector('#a-email')
      if shot: await pg.screenshot(path=shot)
      await pg.fill('#a-email',mail); await pg.fill('#a-clave','clave-de-prueba'); await pg.click('#a-ok'); await pg.wait_for_timeout(600); return c,pg
    async def go(pg,h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(250)
    c1,j=await ses('jefa@prueba.test','w0.png')
    await j.click('text=Cargar persona'); await j.fill('#f-nombre','Ana Prueba'); await j.fill('#f-sueldo','500000'); await j.fill('#f-notas','nota privada'); await j.click('#ok'); await j.wait_for_timeout(400)
    await go(j,'equipo'); await j.click('td >> text=Registrar pago'); await j.click('#ok'); await j.wait_for_timeout(400)
    await go(j,'contactos'); await j.click('text=Cargar contacto >> nth=0'); await j.fill('#f-nombre','Lucía'); await j.click('#ok'); await j.wait_for_timeout(400)
    # sin acceso
    c2,s=await ses('secre@prueba.test'); print('sin acceso:',(await s.inner_text('#acceso-c')).replace('\n',' | ')); 
    await go(j,'ajustes'); await j.wait_for_timeout(300); await j.fill('#ae','Secre@prueba.test'); await j.click('text=Dar acceso'); await j.wait_for_timeout(500); await j.screenshot(path='w1.png',full_page=True)
    await j.fill('#nu','Casa Alma'); await j.click('text=Sumar unidad'); await j.wait_for_timeout(400); print('unidades:',await j.locator('.chip').all_inner_texts())
    await s.click('text=Probar de nuevo'); await s.wait_for_timeout(700)
    # permisos en el servidor
    r=await s.evaluate("fetch('/api/datos').then(r=>r.text())"); print('fuga:', [x for x in('500000','nota privada','sueldo','pagos') if x in r], 'colecciones:',sorted({f['c'] for f in json.loads(r)['filas']}))
    J="{method:'%s',headers:{'content-type':'application/json'},body:JSON.stringify(%s)}"
    for u,m,bd in [('datos/pagos/x','PUT','{datos:{},rev:null}'),('datos/equipo/x','PUT','{datos:{},rev:null}'),('datos/ajustes/general','DELETE','{}'),('accesos','PUT',"{email:'secre@prueba.test',rol:'admin'}"),('accesos','GET',None),('datos/otra/x','PUT','{datos:{},rev:null}')]:
      op=(J%(m,bd)) if bd else '{}'
      print(u,m,await s.evaluate(f"fetch('/api/{u}',{op}).then(r=>r.status)"))
    for h in ['inicio','equipo','caja','ajustes','agenda','eventos','contactos']: await go(s,h); (h=='equipo') and await s.screenshot(path='w2.png')
    # conflicto: ambas editan a Lucía
    await go(j,'contactos')
    for x in (j,s): await x.click('text=Lucía'); await x.click('#drawer >> text=Editar')
    await s.fill('#f-apellido','DeSecre'); await s.click('#ok'); await s.wait_for_timeout(400)
    await j.fill('#f-apellido','DeJefa'); await j.click('#ok'); await j.wait_for_timeout(400); print('conflicto:',await j.inner_text('#fe'))
    # otro tab enfoca -> se actualiza; el conflicto sigue protegido con el formulario abierto
    await j.evaluate("dispatchEvent(new Event('focus'))"); await j.wait_for_timeout(500); await j.click('#ok'); await j.wait_for_timeout(300); print('sigue:',(await j.inner_text('#fe'))[:20])
    await j.click('text=Cancelar'); print('ficha jefa:',await j.inner_text('#dr h2')); 
    # borrar y deshacer
    await j.click('#drawer >> text=Editar'); await j.click('text=Borrar'); await j.wait_for_timeout(400); await j.click('#toast button'); await j.wait_for_timeout(400); print('tras deshacer:',await j.locator('td .lk').all_inner_texts())
    # seguimiento hecho + deshacer
    await j.click('td >> text=Lucía'); await j.click('text=Anotar seguimiento'); await j.fill('#f-resumen','x'); await j.fill('#f-proximo','llamar'); await j.fill('#f-vence','2026-01-01'); await j.click('#ok'); await j.wait_for_timeout(300); await go(j,'inicio'); await j.click('text=Hecho'); await j.wait_for_timeout(300); await j.click('#toast button'); await j.wait_for_timeout(300); print('seguimiento volvió:',await j.locator('text=llamar').count())
    # sesión vencida
    await s.click('#drawer >> text=Editar'); await s.fill('#f-notas','texto sin guardar'); await c2.clear_cookies(); await s.click('#ok'); await s.wait_for_timeout(400); print('vencida:',await s.inner_text('#a-msg')); await s.fill('#a-email','secre@prueba.test'); await s.fill('#a-clave','clave-de-prueba'); await s.click('#a-ok'); await s.wait_for_timeout(500); print('conserva:',await s.input_value('#f-notas')); await s.click('#ok'); await s.wait_for_timeout(400); print('aviso:',await s.inner_text('#fe'));print('guardó:',not await s.evaluate("document.getElementById('dlg').open"))
    async with j.expect_download() as d: await go(j,'ajustes'); await j.click('text=Contactos (')
    print('csv:',(await d.value).suggested_filename)
    # quitar acceso corta al instante
    await j.click('text=Quitar'); await j.wait_for_timeout(300); print('quitada:',await s.evaluate("fetch('/api/datos').then(r=>r.status)"))
    await j.set_viewport_size({'width':390,'height':800}); await j.screenshot(path='w3.png'); print('ancho',await j.evaluate('document.documentElement.scrollWidth')); await j.click('text=Salir'); await j.wait_for_timeout(600); await j.screenshot(path='w4.png')
    print('errs',errs); await b.close()
asyncio.run(main())
