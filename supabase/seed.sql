-- Datos de EJEMPLO para pruebas locales. En producción, oficinas y datos tributarios se cargan desde Ajustes.
insert into empresa(ruc, razon_social, nombre_comercial, direccion_matriz) values ('1790000001001','EMPRESA DE EJEMPLO','Transcargo S.A.','Dirección de ejemplo');
insert into oficinas(codigo, nombre, provincia, ciudad, direccion, establecimiento) values
 ('UIO','Quito','17','Quito','Dirección de ejemplo','001'),('GYE','Guayaquil','09','Guayaquil','Dirección de ejemplo','002'),('CUE','Cuenca','01','Cuenca','Dirección de ejemplo','003');
insert into puntos_emision(oficina_id, codigo) select id, '001' from oficinas;
