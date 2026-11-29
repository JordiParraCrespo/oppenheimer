/**
 * AEMET's files as they were published on 2026-11-29, byte for byte as text
 * (the hourly forecasts are ISO-8859-15, which `aemetFile` serves back as
 * those bytes; the warnings are UTF-8). Served by name, as AEMET serves them.
 */
export const AEMET_FILES: Readonly<Record<string, { text: string; encoding: 'latin1' | 'utf8' }>> =
  {
    'CAP_AFAC65_RSS.xml': {
      encoding: 'utf8',
      text: `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>AEMET - Avisos de fenómenos meteorológicos adversos - Canarias</title>
    <link>https://www.aemet.es/es/eltiempo/prediccion/avisos?k=coo</link>
    <description>Avisos de fenómenos meteorológicos adversos según el Plan Meteoalerta de la Agencia Estatal de Meteorología (AEMET) para Canarias.</description>
    <language>es</language>
    <copyright>https://www.aemet.es/es/nota_legal</copyright>
    <pubDate>2026-11-28T22:50:02+00:00</pubDate>
    <lastBuildDate>2026-11-28T22:50:02+00:00</lastBuildDate>
    <image>
      <url>https://www.aemet.es/imagenes/gif/logo_AEMET_web.gif</url>
    </image>
    <item>
      <title>Estado completo de avisos para Canarias. No hay avisos para Canarias</title>
      <description>Fichero tar.gz que contiene todos los avisos para Canarias de 22:50 28-11-2026 WET (UTC) a 23:59 01-12-2026 WET (UTC).</description>
      <link>https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261128225002_AFAC65.tar.gz</link>
      <guid>Z_CAP_C_LEMM_20261128225002_AFAC65.tar.gz</guid>
      <pubDate>2026-11-28T22:50:02+00:00</pubDate>
    </item>
  </channel>
</rss>
`,
    },
    'CAP_AFAC69_RSS.xml': {
      encoding: 'utf8',
      text: `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>AEMET - Avisos de fenómenos meteorológicos adversos - Cataluña</title>
    <link>https://www.aemet.es/es/eltiempo/prediccion/avisos?k=cat</link>
    <description>Avisos de fenómenos meteorológicos adversos según el Plan Meteoalerta de la Agencia Estatal de Meteorología (AEMET) para Cataluña.</description>
    <language>es</language>
    <copyright>https://www.aemet.es/es/nota_legal</copyright>
    <pubDate>2026-11-28T22:50:02+00:00</pubDate>
    <lastBuildDate>2026-11-28T22:50:02+00:00</lastBuildDate>
    <image>
      <url>https://www.aemet.es/imagenes/gif/logo_AEMET_web.gif</url>
    </image>
    <item>
      <title>Estado completo de avisos para Cataluña. No hay avisos para Cataluña</title>
      <description>Fichero tar.gz que contiene todos los avisos para Cataluña de 23:50 28-11-2026 CET (UTC+1) a 23:59 01-12-2026 CET (UTC+1).</description>
      <link>https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261128225002_AFAC69.tar.gz</link>
      <guid>Z_CAP_C_LEMM_20261128225002_AFAC69.tar.gz</guid>
      <pubDate>2026-11-28T22:50:02+00:00</pubDate>
    </item>
  </channel>
</rss>
`,
    },
    'CAP_AFAC72_RSS.xml': {
      encoding: 'utf8',
      text: `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>AEMET - Avisos de fenómenos meteorológicos adversos - Comunidad de Madrid</title>
    <link>https://www.aemet.es/es/eltiempo/prediccion/avisos?k=mad</link>
    <description>Avisos de fenómenos meteorológicos adversos según el Plan Meteoalerta de la Agencia Estatal de Meteorología (AEMET) para Comunidad de Madrid.</description>
    <language>es</language>
    <copyright>https://www.aemet.es/es/nota_legal</copyright>
    <pubDate>2026-11-28T22:50:02+00:00</pubDate>
    <lastBuildDate>2026-11-28T22:50:02+00:00</lastBuildDate>
    <image>
      <url>https://www.aemet.es/imagenes/gif/logo_AEMET_web.gif</url>
    </image>
    <item>
      <title>Estado completo de avisos para Comunidad de Madrid</title>
      <description>Fichero tar.gz que contiene todos los avisos para Comunidad de Madrid de 23:50 28-11-2026 CET (UTC+1) a 23:59 01-12-2026 CET (UTC+1).</description>
      <link>https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261128225002_AFAC72.tar.gz</link>
      <guid>Z_CAP_C_LEMM_20261128225002_AFAC72.tar.gz</guid>
      <pubDate>2026-11-28T22:50:02+00:00</pubDate>
    </item>
    <item>
      <title>Aviso. Nivel amarillo. Nieblas. Metropolitana y Henares</title>
      <description>Aviso de visibilidad de nivel amarillo de 00:00 29-11-2026 CET (UTC+1) a 09:59 29-11-2026 CET (UTC+1).</description>
      <link>https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261128172556_AFAZ722802NINI2909.xml</link>
      <guid>Z_CAP_C_LEMM_20261128172556_AFAZ722802NINI2909.xml</guid>
      <pubDate>2026-11-28T17:25:56+00:00</pubDate>
    </item>
    <item>
      <title>Aviso. Nivel amarillo. Nieblas. Sur, Vegas y Oeste</title>
      <description>Aviso de visibilidad de nivel amarillo de 00:00 29-11-2026 CET (UTC+1) a 09:59 29-11-2026 CET (UTC+1).</description>
      <link>https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261128095854_AFAZ722803NINI2909.xml</link>
      <guid>Z_CAP_C_LEMM_20261128095854_AFAZ722803NINI2909.xml</guid>
      <pubDate>2026-11-28T09:58:54+00:00</pubDate>
    </item>
  </channel>
</rss>
`,
    },
    'Z_CAP_C_LEMM_20261128095854_AFAZ722803NINI2909.xml': {
      encoding: 'utf8',
      text: `<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns = "urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>2.49.0.0.724.0.ES.20261128095854.722803NINI29091795859934</identifier>
  <sender>http://www.aemet.es</sender>
  <sent>2026-11-28T09:58:54-00:00</sent>
  <status>Actual</status>
  <msgType>Alert</msgType>
  <scope>Public</scope>
  <info>
    <language>es-ES</language>
    <category>Met</category>
    <event>Aviso de nieblas de nivel amarillo</event>
    <responseType>Monitor</responseType>
    <urgency>Future</urgency>
    <severity>Moderate</severity>
    <certainty>Likely</certainty>
    <eventCode>
      <valueName>AEMET-Meteoalerta fenomeno</valueName>
      <value>NI;Nieblas</value>
    </eventCode>
    <effective>2026-11-28T10:58:54+01:00</effective>
    <onset>2026-11-29T00:00:00+01:00</onset>
    <expires>2026-11-29T09:59:59+01:00</expires>
    <senderName>AEMET. Agencia Estatal de Meteorología</senderName>
    <headline>Aviso de nieblas de nivel amarillo. Sur, Vegas y Oeste</headline>
    <description>Visibilidad: 200 m.</description>
    <instruction>Esté atento. Manténgase informado de la predicción meteorológica más actualizada. Se pueden producir daños moderados a personas y bienes, especialmente a aquellos vulnerables o en zonas expuestas al fenómeno.</instruction>
    <web>https://www.aemet.es/es/eltiempo/prediccion/avisos</web>
    <contact>AEMET</contact>
    <parameter>
      <valueName>AEMET-Meteoalerta nivel</valueName>
      <value>amarillo</value>
    </parameter>
    <parameter>
      <valueName>AEMET-Meteoalerta parametro</valueName>
      <value>NI;Visibilidad;200 m</value>
    </parameter>
    <parameter>
      <valueName>AEMET-Meteoalerta probabilidad</valueName>
      <value>40%-70%</value>
    </parameter>
    <area>
      <areaDesc>Sur, Vegas y Oeste</areaDesc>
      <polygon>40.33,-4.54 40.34,-4.55 40.32,-4.5 40.32,-4.45 40.35,-4.44 40.39,-4.44 40.41,-4.41 40.42,-4.32 40.43,-4.24 40.47,-4.16 40.52,-4.13 40.45,-4.09 40.45,-4.04 40.49,-4.0 40.52,-3.98 40.51,-3.94 40.46,-3.94 40.44,-3.95 40.38,-3.94 40.36,-4.0 40.33,-4.0 40.3,-3.94 40.28,-3.81 40.25,-3.8 40.25,-3.76 40.27,-3.74 40.27,-3.69 40.29,-3.65 40.27,-3.62 40.3,-3.55 40.29,-3.52 40.26,-3.48 40.26,-3.41 40.27,-3.35 40.32,-3.33 40.33,-3.29 40.36,-3.27 40.39,-3.28 40.4,-3.22 40.44,-3.2 40.44,-3.15 40.41,-3.13 40.33,-3.15 40.31,-3.18 40.27,-3.18 40.26,-3.16 40.29,-3.11 40.23,-3.08 40.19,-3.09 40.16,-3.07 40.15,-3.1 40.1,-3.05 40.07,-3.09 40.07,-3.16 40.05,-3.26 40.05,-3.3 40.08,-3.33 40.08,-3.38 40.05,-3.39 40.04,-3.44 40.04,-3.51 40.02,-3.53 40.01,-3.59 39.95,-3.7 39.94,-3.74 39.88,-3.8 39.89,-3.81 39.9,-3.86 39.93,-3.88 39.96,-3.77 40.02,-3.7 40.02,-3.68 40.06,-3.62 40.11,-3.61 40.15,-3.72 40.14,-3.77 40.18,-3.8 40.16,-3.83 40.19,-3.86 40.19,-3.91 40.21,-3.95 40.21,-3.99 40.27,-4.07 40.24,-4.1 40.25,-4.15 40.29,-4.18 40.27,-4.2 40.27,-4.24 40.24,-4.27 40.22,-4.29 40.24,-4.35 40.31,-4.36 40.28,-4.4 40.23,-4.45 40.23,-4.48 40.2,-4.53 40.22,-4.58 40.26,-4.57 40.29,-4.53 40.33,-4.54</polygon>
      <geocode>
        <valueName>AEMET-Meteoalerta zona</valueName>
        <value>722803</value>
      </geocode>
    </area>
  </info>
  <info>
    <language>en-GB</language>
    <category>Met</category>
    <event>Moderate fog warning</event>
    <responseType>Monitor</responseType>
    <urgency>Future</urgency>
    <severity>Moderate</severity>
    <certainty>Likely</certainty>
    <eventCode>
      <valueName>AEMET-Meteoalerta fenomeno</valueName>
      <value>NI;Nieblas</value>
    </eventCode>
    <effective>2026-11-28T10:58:54+01:00</effective>
    <onset>2026-11-29T00:00:00+01:00</onset>
    <expires>2026-11-29T09:59:59+01:00</expires>
    <senderName>AEMET. State Meteorological Agency</senderName>
    <headline>Moderate fog warning. Sur, Vegas y Oeste</headline>
    <description>Visibility: 200 m.</description>
    <instruction>Be aware, keep up to date with the latest weather forecast. Moderate damages to people and properties may occur, especially to those vulnerable or in exposed areas.</instruction>
    <web>https://www.aemet.es/en/eltiempo/prediccion/avisos</web>
    <contact>AEMET</contact>
    <parameter>
      <valueName>AEMET-Meteoalerta nivel</valueName>
      <value>amarillo</value>
    </parameter>
    <parameter>
      <valueName>AEMET-Meteoalerta parametro</valueName>
      <value>NI;Visibility;200 m</value>
    </parameter>
    <parameter>
      <valueName>AEMET-Meteoalerta probabilidad</valueName>
      <value>40%-70%</value>
    </parameter>
    <area>
      <areaDesc>Sur, Vegas y Oeste</areaDesc>
      <polygon>40.33,-4.54 40.34,-4.55 40.32,-4.5 40.32,-4.45 40.35,-4.44 40.39,-4.44 40.41,-4.41 40.42,-4.32 40.43,-4.24 40.47,-4.16 40.52,-4.13 40.45,-4.09 40.45,-4.04 40.49,-4.0 40.52,-3.98 40.51,-3.94 40.46,-3.94 40.44,-3.95 40.38,-3.94 40.36,-4.0 40.33,-4.0 40.3,-3.94 40.28,-3.81 40.25,-3.8 40.25,-3.76 40.27,-3.74 40.27,-3.69 40.29,-3.65 40.27,-3.62 40.3,-3.55 40.29,-3.52 40.26,-3.48 40.26,-3.41 40.27,-3.35 40.32,-3.33 40.33,-3.29 40.36,-3.27 40.39,-3.28 40.4,-3.22 40.44,-3.2 40.44,-3.15 40.41,-3.13 40.33,-3.15 40.31,-3.18 40.27,-3.18 40.26,-3.16 40.29,-3.11 40.23,-3.08 40.19,-3.09 40.16,-3.07 40.15,-3.1 40.1,-3.05 40.07,-3.09 40.07,-3.16 40.05,-3.26 40.05,-3.3 40.08,-3.33 40.08,-3.38 40.05,-3.39 40.04,-3.44 40.04,-3.51 40.02,-3.53 40.01,-3.59 39.95,-3.7 39.94,-3.74 39.88,-3.8 39.89,-3.81 39.9,-3.86 39.93,-3.88 39.96,-3.77 40.02,-3.7 40.02,-3.68 40.06,-3.62 40.11,-3.61 40.15,-3.72 40.14,-3.77 40.18,-3.8 40.16,-3.83 40.19,-3.86 40.19,-3.91 40.21,-3.95 40.21,-3.99 40.27,-4.07 40.24,-4.1 40.25,-4.15 40.29,-4.18 40.27,-4.2 40.27,-4.24 40.24,-4.27 40.22,-4.29 40.24,-4.35 40.31,-4.36 40.28,-4.4 40.23,-4.45 40.23,-4.48 40.2,-4.53 40.22,-4.58 40.26,-4.57 40.29,-4.53 40.33,-4.54</polygon>
      <geocode>
        <valueName>AEMET-Meteoalerta zona</valueName>
        <value>722803</value>
      </geocode>
    </area>
  </info>
</alert>
`,
    },
    'Z_CAP_C_LEMM_20261128172556_AFAZ722802NINI2909.xml': {
      encoding: 'utf8',
      text: `<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns = "urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>2.49.0.0.724.0.ES.20261128172556.722802NINI29091795886756</identifier>
  <sender>http://www.aemet.es</sender>
  <sent>2026-11-28T17:25:56-00:00</sent>
  <status>Actual</status>
  <msgType>Alert</msgType>
  <scope>Public</scope>
  <info>
    <language>es-ES</language>
    <category>Met</category>
    <event>Aviso de nieblas de nivel amarillo</event>
    <responseType>Monitor</responseType>
    <urgency>Future</urgency>
    <severity>Moderate</severity>
    <certainty>Likely</certainty>
    <eventCode>
      <valueName>AEMET-Meteoalerta fenomeno</valueName>
      <value>NI;Nieblas</value>
    </eventCode>
    <effective>2026-11-28T18:25:56+01:00</effective>
    <onset>2026-11-29T00:00:00+01:00</onset>
    <expires>2026-11-29T09:59:59+01:00</expires>
    <senderName>AEMET. Agencia Estatal de Meteorología</senderName>
    <headline>Aviso de nieblas de nivel amarillo. Metropolitana y Henares</headline>
    <description>Visibilidad: 200 m.</description>
    <instruction>Esté atento. Manténgase informado de la predicción meteorológica más actualizada. Se pueden producir daños moderados a personas y bienes, especialmente a aquellos vulnerables o en zonas expuestas al fenómeno.</instruction>
    <web>https://www.aemet.es/es/eltiempo/prediccion/avisos</web>
    <contact>AEMET</contact>
    <parameter>
      <valueName>AEMET-Meteoalerta nivel</valueName>
      <value>amarillo</value>
    </parameter>
    <parameter>
      <valueName>AEMET-Meteoalerta parametro</valueName>
      <value>NI;Visibilidad;200 m</value>
    </parameter>
    <parameter>
      <valueName>AEMET-Meteoalerta probabilidad</valueName>
      <value>40%-70%</value>
    </parameter>
    <area>
      <areaDesc>Metropolitana y Henares</areaDesc>
      <polygon>40.51,-3.94 40.55,-3.94 40.59,-3.88 40.6,-3.81 40.62,-3.78 40.61,-3.74 40.65,-3.72 40.62,-3.63 40.67,-3.52 40.67,-3.48 40.69,-3.47 40.67,-3.4 40.64,-3.34 40.6,-3.33 40.52,-3.2 40.44,-3.2 40.4,-3.22 40.39,-3.28 40.36,-3.27 40.33,-3.29 40.32,-3.33 40.27,-3.35 40.26,-3.41 40.26,-3.48 40.29,-3.52 40.3,-3.55 40.27,-3.62 40.29,-3.65 40.27,-3.69 40.27,-3.74 40.25,-3.76 40.25,-3.8 40.28,-3.81 40.3,-3.94 40.33,-4.0 40.36,-4.0 40.38,-3.94 40.44,-3.95 40.46,-3.94 40.51,-3.94</polygon>
      <geocode>
        <valueName>AEMET-Meteoalerta zona</valueName>
        <value>722802</value>
      </geocode>
    </area>
  </info>
  <info>
    <language>en-GB</language>
    <category>Met</category>
    <event>Moderate fog warning</event>
    <responseType>Monitor</responseType>
    <urgency>Future</urgency>
    <severity>Moderate</severity>
    <certainty>Likely</certainty>
    <eventCode>
      <valueName>AEMET-Meteoalerta fenomeno</valueName>
      <value>NI;Nieblas</value>
    </eventCode>
    <effective>2026-11-28T18:25:56+01:00</effective>
    <onset>2026-11-29T00:00:00+01:00</onset>
    <expires>2026-11-29T09:59:59+01:00</expires>
    <senderName>AEMET. State Meteorological Agency</senderName>
    <headline>Moderate fog warning. Metropolitana y Henares</headline>
    <description>Visibility: 200 m.</description>
    <instruction>Be aware, keep up to date with the latest weather forecast. Moderate damages to people and properties may occur, especially to those vulnerable or in exposed areas.</instruction>
    <web>https://www.aemet.es/en/eltiempo/prediccion/avisos</web>
    <contact>AEMET</contact>
    <parameter>
      <valueName>AEMET-Meteoalerta nivel</valueName>
      <value>amarillo</value>
    </parameter>
    <parameter>
      <valueName>AEMET-Meteoalerta parametro</valueName>
      <value>NI;Visibility;200 m</value>
    </parameter>
    <parameter>
      <valueName>AEMET-Meteoalerta probabilidad</valueName>
      <value>40%-70%</value>
    </parameter>
    <area>
      <areaDesc>Metropolitana y Henares</areaDesc>
      <polygon>40.51,-3.94 40.55,-3.94 40.59,-3.88 40.6,-3.81 40.62,-3.78 40.61,-3.74 40.65,-3.72 40.62,-3.63 40.67,-3.52 40.67,-3.48 40.69,-3.47 40.67,-3.4 40.64,-3.34 40.6,-3.33 40.52,-3.2 40.44,-3.2 40.4,-3.22 40.39,-3.28 40.36,-3.27 40.33,-3.29 40.32,-3.33 40.27,-3.35 40.26,-3.41 40.26,-3.48 40.29,-3.52 40.3,-3.55 40.27,-3.62 40.29,-3.65 40.27,-3.69 40.27,-3.74 40.25,-3.76 40.25,-3.8 40.28,-3.81 40.3,-3.94 40.33,-4.0 40.36,-4.0 40.38,-3.94 40.44,-3.95 40.46,-3.94 40.51,-3.94</polygon>
      <geocode>
        <valueName>AEMET-Meteoalerta zona</valueName>
        <value>722802</value>
      </geocode>
    </area>
  </info>
</alert>
`,
    },
    'localidad_h_08019.xml': {
      encoding: 'latin1',
      text: `<?xml version='1.0' encoding='ISO-8859-15'?>
<root xmlns:xsd="https://www.w3.org/2001/XMLSchema" xmlns:xsi="https://www.w3.org/2001/XMLSchema-instance" id="08019" version="1.0" xsi:noNamespaceSchemaLocation="https://www.aemet.es/xsd/localidades_h.xsd">
  <origen>
    <productor>Agencia Estatal de Meteorología - AEMET. Gobierno de España</productor>
    <web>https://www.aemet.es</web>
    <enlace>https://www.aemet.es/es/eltiempo/prediccion/municipios/horas/barcelona-id08019</enlace>
    <language>es</language>
    <copyright>© AEMET. Autorizado el uso de la información y su reproducción citando a AEMET como autora de la misma.</copyright>
    <nota_legal>https://www.aemet.es/es/nota_legal</nota_legal>
  </origen>
  <elaborado>2026-11-29T07:05:10</elaborado>
  <nombre>Barcelona</nombre>
  <provincia>Barcelona</provincia>
  <prediccion>
    <dia fecha="2026-11-29" orto="07:55" ocaso="17:23">
      <estado_cielo periodo="01" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="02" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="03" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="04" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="05" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="06" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="07" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="08" descripcion="Cubierto">16</estado_cielo>
      <estado_cielo periodo="09" descripcion="Cubierto">16</estado_cielo>
      <estado_cielo periodo="10" descripcion="Muy nuboso">15</estado_cielo>
      <estado_cielo periodo="11" descripcion="Muy nuboso">15</estado_cielo>
      <estado_cielo periodo="12" descripcion="Nuboso">14</estado_cielo>
      <estado_cielo periodo="13" descripcion="Nuboso">14</estado_cielo>
      <estado_cielo periodo="14" descripcion="Muy nuboso">15</estado_cielo>
      <estado_cielo periodo="15" descripcion="Nuboso">14</estado_cielo>
      <estado_cielo periodo="16" descripcion="Nubes altas">17</estado_cielo>
      <estado_cielo periodo="17" descripcion="Nubes altas">17</estado_cielo>
      <estado_cielo periodo="18" descripcion="Nubes altas">17n</estado_cielo>
      <estado_cielo periodo="19" descripcion="Nubes altas">17n</estado_cielo>
      <estado_cielo periodo="20" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="21" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="22" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="23" descripcion="Muy nuboso">15n</estado_cielo>
      <precipitacion periodo="01">0</precipitacion>
      <precipitacion periodo="02">0</precipitacion>
      <precipitacion periodo="03">0</precipitacion>
      <precipitacion periodo="04">0</precipitacion>
      <precipitacion periodo="05">0</precipitacion>
      <precipitacion periodo="06">0</precipitacion>
      <precipitacion periodo="07">0</precipitacion>
      <precipitacion periodo="08">0</precipitacion>
      <precipitacion periodo="09">0</precipitacion>
      <precipitacion periodo="10">0</precipitacion>
      <precipitacion periodo="11">0</precipitacion>
      <precipitacion periodo="12">0</precipitacion>
      <precipitacion periodo="13">0</precipitacion>
      <precipitacion periodo="14">0</precipitacion>
      <precipitacion periodo="15">0</precipitacion>
      <precipitacion periodo="16">0</precipitacion>
      <precipitacion periodo="17">0</precipitacion>
      <precipitacion periodo="18">0</precipitacion>
      <precipitacion periodo="19">0</precipitacion>
      <precipitacion periodo="20">0</precipitacion>
      <precipitacion periodo="21">0</precipitacion>
      <precipitacion periodo="22">0</precipitacion>
      <precipitacion periodo="23">0</precipitacion>
      <prob_precipitacion periodo="0107">0</prob_precipitacion>
      <prob_precipitacion periodo="0713">0</prob_precipitacion>
      <prob_precipitacion periodo="1319">0</prob_precipitacion>
      <prob_precipitacion periodo="1901">0</prob_precipitacion>
      <prob_tormenta periodo="0107">0</prob_tormenta>
      <prob_tormenta periodo="0713">0</prob_tormenta>
      <prob_tormenta periodo="1319">0</prob_tormenta>
      <prob_tormenta periodo="1901">0</prob_tormenta>
      <nieve periodo="01">0</nieve>
      <nieve periodo="02">0</nieve>
      <nieve periodo="03">0</nieve>
      <nieve periodo="04">0</nieve>
      <nieve periodo="05">0</nieve>
      <nieve periodo="06">0</nieve>
      <nieve periodo="07">0</nieve>
      <nieve periodo="08">0</nieve>
      <nieve periodo="09">0</nieve>
      <nieve periodo="10">0</nieve>
      <nieve periodo="11">0</nieve>
      <nieve periodo="12">0</nieve>
      <nieve periodo="13">0</nieve>
      <nieve periodo="14">0</nieve>
      <nieve periodo="15">0</nieve>
      <nieve periodo="16">0</nieve>
      <nieve periodo="17">0</nieve>
      <nieve periodo="18">0</nieve>
      <nieve periodo="19">0</nieve>
      <nieve periodo="20">0</nieve>
      <nieve periodo="21">0</nieve>
      <nieve periodo="22">0</nieve>
      <nieve periodo="23">0</nieve>
      <prob_nieve periodo="0107">0</prob_nieve>
      <prob_nieve periodo="0713">0</prob_nieve>
      <prob_nieve periodo="1319">0</prob_nieve>
      <prob_nieve periodo="1901">0</prob_nieve>
      <temperatura periodo="02">13</temperatura>
      <temperatura periodo="03">13</temperatura>
      <temperatura periodo="04">12</temperatura>
      <temperatura periodo="05">12</temperatura>
      <temperatura periodo="06">12</temperatura>
      <temperatura periodo="07">12</temperatura>
      <temperatura periodo="08">12</temperatura>
      <temperatura periodo="09">12</temperatura>
      <temperatura periodo="10">12</temperatura>
      <temperatura periodo="11">13</temperatura>
      <temperatura periodo="12">14</temperatura>
      <temperatura periodo="13">15</temperatura>
      <temperatura periodo="14">15</temperatura>
      <temperatura periodo="15">16</temperatura>
      <temperatura periodo="16">15</temperatura>
      <temperatura periodo="17">15</temperatura>
      <temperatura periodo="18">14</temperatura>
      <temperatura periodo="19">14</temperatura>
      <temperatura periodo="20">14</temperatura>
      <temperatura periodo="21">13</temperatura>
      <temperatura periodo="22">13</temperatura>
      <temperatura periodo="23">13</temperatura>
      <sens_termica periodo="02">13</sens_termica>
      <sens_termica periodo="03">13</sens_termica>
      <sens_termica periodo="04">12</sens_termica>
      <sens_termica periodo="05">12</sens_termica>
      <sens_termica periodo="06">12</sens_termica>
      <sens_termica periodo="07">12</sens_termica>
      <sens_termica periodo="08">12</sens_termica>
      <sens_termica periodo="09">12</sens_termica>
      <sens_termica periodo="10">12</sens_termica>
      <sens_termica periodo="11">13</sens_termica>
      <sens_termica periodo="12">14</sens_termica>
      <sens_termica periodo="13">15</sens_termica>
      <sens_termica periodo="14">15</sens_termica>
      <sens_termica periodo="15">16</sens_termica>
      <sens_termica periodo="16">15</sens_termica>
      <sens_termica periodo="17">15</sens_termica>
      <sens_termica periodo="18">14</sens_termica>
      <sens_termica periodo="19">14</sens_termica>
      <sens_termica periodo="20">14</sens_termica>
      <sens_termica periodo="21">13</sens_termica>
      <sens_termica periodo="22">13</sens_termica>
      <sens_termica periodo="23">13</sens_termica>
      <humedad_relativa periodo="02">83</humedad_relativa>
      <humedad_relativa periodo="03">85</humedad_relativa>
      <humedad_relativa periodo="04">85</humedad_relativa>
      <humedad_relativa periodo="05">87</humedad_relativa>
      <humedad_relativa periodo="06">89</humedad_relativa>
      <humedad_relativa periodo="07">93</humedad_relativa>
      <humedad_relativa periodo="08">92</humedad_relativa>
      <humedad_relativa periodo="09">90</humedad_relativa>
      <humedad_relativa periodo="10">86</humedad_relativa>
      <humedad_relativa periodo="11">78</humedad_relativa>
      <humedad_relativa periodo="12">70</humedad_relativa>
      <humedad_relativa periodo="13">64</humedad_relativa>
      <humedad_relativa periodo="14">61</humedad_relativa>
      <humedad_relativa periodo="15">63</humedad_relativa>
      <humedad_relativa periodo="16">66</humedad_relativa>
      <humedad_relativa periodo="17">69</humedad_relativa>
      <humedad_relativa periodo="18">70</humedad_relativa>
      <humedad_relativa periodo="19">70</humedad_relativa>
      <humedad_relativa periodo="20">70</humedad_relativa>
      <humedad_relativa periodo="21">71</humedad_relativa>
      <humedad_relativa periodo="22">74</humedad_relativa>
      <humedad_relativa periodo="23">79</humedad_relativa>
      <viento periodo="02">
        <direccion>N</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="02">15</racha_max>
      <viento periodo="03">
        <direccion>N</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="03">12</racha_max>
      <viento periodo="04">
        <direccion>N</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="04">11</racha_max>
      <viento periodo="05">
        <direccion>N</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="05">12</racha_max>
      <viento periodo="06">
        <direccion>N</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="06">13</racha_max>
      <viento periodo="07">
        <direccion>N</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="07">12</racha_max>
      <viento periodo="08">
        <direccion>N</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="08">12</racha_max>
      <viento periodo="09">
        <direccion>N</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="09">17</racha_max>
      <viento periodo="10">
        <direccion>N</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="10">17</racha_max>
      <viento periodo="11">
        <direccion>N</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="11">17</racha_max>
      <viento periodo="12">
        <direccion>N</direccion>
        <velocidad>4</velocidad>
      </viento>
      <racha_max periodo="12">12</racha_max>
      <viento periodo="13">
        <direccion>NO</direccion>
        <velocidad>4</velocidad>
      </viento>
      <racha_max periodo="13">13</racha_max>
      <viento periodo="14">
        <direccion>O</direccion>
        <velocidad>5</velocidad>
      </viento>
      <racha_max periodo="14">15</racha_max>
      <viento periodo="15">
        <direccion>O</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="15">15</racha_max>
      <viento periodo="16">
        <direccion>NO</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="16">14</racha_max>
      <viento periodo="17">
        <direccion>NO</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="17">10</racha_max>
      <viento periodo="18">
        <direccion>NO</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="18">12</racha_max>
      <viento periodo="19">
        <direccion>NO</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="19">13</racha_max>
      <viento periodo="20">
        <direccion>NO</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="20">16</racha_max>
      <viento periodo="21">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="21">16</racha_max>
      <viento periodo="22">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="22">17</racha_max>
      <viento periodo="23">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="23">16</racha_max>
    </dia>
    <dia fecha="2026-11-30" orto="07:56" ocaso="17:23">
      <estado_cielo periodo="00" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="01" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="02" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="03" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="04" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="05" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="06" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="07" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="08" descripcion="Muy nuboso">15</estado_cielo>
      <estado_cielo periodo="09" descripcion="Cubierto">16</estado_cielo>
      <estado_cielo periodo="10" descripcion="Cubierto">16</estado_cielo>
      <estado_cielo periodo="11" descripcion="Cubierto">16</estado_cielo>
      <estado_cielo periodo="12" descripcion="Muy nuboso">15</estado_cielo>
      <estado_cielo periodo="13" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="14" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="15" descripcion="Nuboso">14</estado_cielo>
      <estado_cielo periodo="16" descripcion="Nuboso">14</estado_cielo>
      <estado_cielo periodo="17" descripcion="Nuboso">14</estado_cielo>
      <estado_cielo periodo="18" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="19" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="20" descripcion="Despejado">11n</estado_cielo>
      <estado_cielo periodo="21" descripcion="Despejado">11n</estado_cielo>
      <estado_cielo periodo="22" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="23" descripcion="Muy nuboso">15n</estado_cielo>
      <precipitacion periodo="00">0</precipitacion>
      <precipitacion periodo="01">0</precipitacion>
      <precipitacion periodo="02">0</precipitacion>
      <precipitacion periodo="03">0</precipitacion>
      <precipitacion periodo="04">0</precipitacion>
      <precipitacion periodo="05">0</precipitacion>
      <precipitacion periodo="06">0</precipitacion>
      <precipitacion periodo="07">0</precipitacion>
      <precipitacion periodo="08">0</precipitacion>
      <precipitacion periodo="09">0</precipitacion>
      <precipitacion periodo="10">0</precipitacion>
      <precipitacion periodo="11">0</precipitacion>
      <precipitacion periodo="12">0</precipitacion>
      <precipitacion periodo="13">0</precipitacion>
      <precipitacion periodo="14">0</precipitacion>
      <precipitacion periodo="15">0</precipitacion>
      <precipitacion periodo="16">0</precipitacion>
      <precipitacion periodo="17">0</precipitacion>
      <precipitacion periodo="18">0</precipitacion>
      <precipitacion periodo="19">0</precipitacion>
      <precipitacion periodo="20">0</precipitacion>
      <precipitacion periodo="21">0</precipitacion>
      <precipitacion periodo="22">0</precipitacion>
      <precipitacion periodo="23">0</precipitacion>
      <prob_precipitacion periodo="0107">0</prob_precipitacion>
      <prob_precipitacion periodo="0713">0</prob_precipitacion>
      <prob_precipitacion periodo="1319">0</prob_precipitacion>
      <prob_precipitacion periodo="1901">5</prob_precipitacion>
      <prob_tormenta periodo="0107">0</prob_tormenta>
      <prob_tormenta periodo="0713">0</prob_tormenta>
      <prob_tormenta periodo="1319">0</prob_tormenta>
      <prob_tormenta periodo="1901">0</prob_tormenta>
      <nieve periodo="00">0</nieve>
      <nieve periodo="01">0</nieve>
      <nieve periodo="02">0</nieve>
      <nieve periodo="03">0</nieve>
      <nieve periodo="04">0</nieve>
      <nieve periodo="05">0</nieve>
      <nieve periodo="06">0</nieve>
      <nieve periodo="07">0</nieve>
      <nieve periodo="08">0</nieve>
      <nieve periodo="09">0</nieve>
      <nieve periodo="10">0</nieve>
      <nieve periodo="11">0</nieve>
      <nieve periodo="12">0</nieve>
      <nieve periodo="13">0</nieve>
      <nieve periodo="14">0</nieve>
      <nieve periodo="15">0</nieve>
      <nieve periodo="16">0</nieve>
      <nieve periodo="17">0</nieve>
      <nieve periodo="18">0</nieve>
      <nieve periodo="19">0</nieve>
      <nieve periodo="20">0</nieve>
      <nieve periodo="21">0</nieve>
      <nieve periodo="22">0</nieve>
      <nieve periodo="23">0</nieve>
      <prob_nieve periodo="0107">0</prob_nieve>
      <prob_nieve periodo="0713">0</prob_nieve>
      <prob_nieve periodo="1319">0</prob_nieve>
      <prob_nieve periodo="1901">0</prob_nieve>
      <temperatura periodo="00">13</temperatura>
      <temperatura periodo="01">13</temperatura>
      <temperatura periodo="02">13</temperatura>
      <temperatura periodo="03">12</temperatura>
      <temperatura periodo="04">11</temperatura>
      <temperatura periodo="05">11</temperatura>
      <temperatura periodo="06">10</temperatura>
      <temperatura periodo="07">10</temperatura>
      <temperatura periodo="08">11</temperatura>
      <temperatura periodo="09">11</temperatura>
      <temperatura periodo="10">12</temperatura>
      <temperatura periodo="11">13</temperatura>
      <temperatura periodo="12">15</temperatura>
      <temperatura periodo="13">17</temperatura>
      <temperatura periodo="14">17</temperatura>
      <temperatura periodo="15">17</temperatura>
      <temperatura periodo="16">17</temperatura>
      <temperatura periodo="17">16</temperatura>
      <temperatura periodo="18">15</temperatura>
      <temperatura periodo="19">14</temperatura>
      <temperatura periodo="20">13</temperatura>
      <temperatura periodo="21">13</temperatura>
      <temperatura periodo="22">12</temperatura>
      <temperatura periodo="23">12</temperatura>
      <sens_termica periodo="00">13</sens_termica>
      <sens_termica periodo="01">13</sens_termica>
      <sens_termica periodo="02">13</sens_termica>
      <sens_termica periodo="03">12</sens_termica>
      <sens_termica periodo="04">11</sens_termica>
      <sens_termica periodo="05">11</sens_termica>
      <sens_termica periodo="06">10</sens_termica>
      <sens_termica periodo="07">10</sens_termica>
      <sens_termica periodo="08">11</sens_termica>
      <sens_termica periodo="09">11</sens_termica>
      <sens_termica periodo="10">12</sens_termica>
      <sens_termica periodo="11">13</sens_termica>
      <sens_termica periodo="12">15</sens_termica>
      <sens_termica periodo="13">17</sens_termica>
      <sens_termica periodo="14">17</sens_termica>
      <sens_termica periodo="15">17</sens_termica>
      <sens_termica periodo="16">17</sens_termica>
      <sens_termica periodo="17">16</sens_termica>
      <sens_termica periodo="18">15</sens_termica>
      <sens_termica periodo="19">14</sens_termica>
      <sens_termica periodo="20">13</sens_termica>
      <sens_termica periodo="21">13</sens_termica>
      <sens_termica periodo="22">12</sens_termica>
      <sens_termica periodo="23">12</sens_termica>
      <humedad_relativa periodo="00">86</humedad_relativa>
      <humedad_relativa periodo="01">85</humedad_relativa>
      <humedad_relativa periodo="02">84</humedad_relativa>
      <humedad_relativa periodo="03">87</humedad_relativa>
      <humedad_relativa periodo="04">89</humedad_relativa>
      <humedad_relativa periodo="05">86</humedad_relativa>
      <humedad_relativa periodo="06">88</humedad_relativa>
      <humedad_relativa periodo="07">90</humedad_relativa>
      <humedad_relativa periodo="08">84</humedad_relativa>
      <humedad_relativa periodo="09">80</humedad_relativa>
      <humedad_relativa periodo="10">76</humedad_relativa>
      <humedad_relativa periodo="11">70</humedad_relativa>
      <humedad_relativa periodo="12">62</humedad_relativa>
      <humedad_relativa periodo="13">58</humedad_relativa>
      <humedad_relativa periodo="14">58</humedad_relativa>
      <humedad_relativa periodo="15">60</humedad_relativa>
      <humedad_relativa periodo="16">66</humedad_relativa>
      <humedad_relativa periodo="17">70</humedad_relativa>
      <humedad_relativa periodo="18">73</humedad_relativa>
      <humedad_relativa periodo="19">70</humedad_relativa>
      <humedad_relativa periodo="20">73</humedad_relativa>
      <humedad_relativa periodo="21">76</humedad_relativa>
      <humedad_relativa periodo="22">78</humedad_relativa>
      <humedad_relativa periodo="23">79</humedad_relativa>
      <viento periodo="00">
        <direccion>NO</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="00">15</racha_max>
      <viento periodo="01">
        <direccion>NO</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="01">16</racha_max>
      <viento periodo="02">
        <direccion>NO</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="02">16</racha_max>
      <viento periodo="03">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="03">18</racha_max>
      <viento periodo="04">
        <direccion>NO</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="04">22</racha_max>
      <viento periodo="05">
        <direccion>NO</direccion>
        <velocidad>13</velocidad>
      </viento>
      <racha_max periodo="05">22</racha_max>
      <viento periodo="06">
        <direccion>NO</direccion>
        <velocidad>13</velocidad>
      </viento>
      <racha_max periodo="06">21</racha_max>
      <viento periodo="07">
        <direccion>NO</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="07">19</racha_max>
      <viento periodo="08">
        <direccion>NO</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="08">22</racha_max>
      <viento periodo="09">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="09">18</racha_max>
      <viento periodo="10">
        <direccion>NO</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="10">20</racha_max>
      <viento periodo="11">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="11">20</racha_max>
      <viento periodo="12">
        <direccion>NO</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="12">23</racha_max>
      <viento periodo="13">
        <direccion>NO</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="13">21</racha_max>
      <viento periodo="14">
        <direccion>O</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="14">17</racha_max>
      <viento periodo="15">
        <direccion>O</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="15">17</racha_max>
      <viento periodo="16">
        <direccion>SO</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="16">16</racha_max>
      <viento periodo="17">
        <direccion>SO</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="17">11</racha_max>
      <viento periodo="18">
        <direccion>O</direccion>
        <velocidad>5</velocidad>
      </viento>
      <racha_max periodo="18">16</racha_max>
      <viento periodo="19">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="19">15</racha_max>
      <viento periodo="20">
        <direccion>NO</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="20">17</racha_max>
      <viento periodo="21">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="21">18</racha_max>
      <viento periodo="22">
        <direccion>NO</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="22">18</racha_max>
      <viento periodo="23">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="23">17</racha_max>
    </dia>
    <dia fecha="2026-12-01" orto="07:57" ocaso="17:22">
      <estado_cielo periodo="00" descripcion="Despejado">11n</estado_cielo>
      <precipitacion periodo="00">0</precipitacion>
      <nieve periodo="00">0</nieve>
      <temperatura periodo="00">12</temperatura>
      <sens_termica periodo="00">12</sens_termica>
      <humedad_relativa periodo="00">81</humedad_relativa>
      <viento periodo="00">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="00">17</racha_max>
    </dia>
  </prediccion>
</root>
`,
    },
    'localidad_h_28079.xml': {
      encoding: 'latin1',
      text: `<?xml version='1.0' encoding='ISO-8859-15'?>
<root xmlns:xsd="https://www.w3.org/2001/XMLSchema" xmlns:xsi="https://www.w3.org/2001/XMLSchema-instance" id="28079" version="1.0" xsi:noNamespaceSchemaLocation="https://www.aemet.es/xsd/localidades_h.xsd">
  <origen>
    <productor>Agencia Estatal de Meteorología - AEMET. Gobierno de España</productor>
    <web>https://www.aemet.es</web>
    <enlace>https://www.aemet.es/es/eltiempo/prediccion/municipios/horas/madrid-id28079</enlace>
    <language>es</language>
    <copyright>© AEMET. Autorizado el uso de la información y su reproducción citando a AEMET como autora de la misma.</copyright>
    <nota_legal>https://www.aemet.es/es/nota_legal</nota_legal>
  </origen>
  <elaborado>2026-11-29T07:05:10</elaborado>
  <nombre>Madrid</nombre>
  <provincia>Madrid</provincia>
  <prediccion>
    <dia fecha="2026-11-29" orto="08:16" ocaso="17:49">
      <estado_cielo periodo="01" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="02" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="03" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="04" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="05" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="06" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="07" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="08" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="09" descripcion="Cubierto">16</estado_cielo>
      <estado_cielo periodo="10" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="11" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="12" descripcion="Nubes altas">17</estado_cielo>
      <estado_cielo periodo="13" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="14" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="15" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="16" descripcion="Nubes altas">17</estado_cielo>
      <estado_cielo periodo="17" descripcion="Muy nuboso">15</estado_cielo>
      <estado_cielo periodo="18" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="19" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="20" descripcion="Nubes altas">17n</estado_cielo>
      <estado_cielo periodo="21" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="22" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="23" descripcion="Cubierto">16n</estado_cielo>
      <precipitacion periodo="01">0</precipitacion>
      <precipitacion periodo="02">0</precipitacion>
      <precipitacion periodo="03">0</precipitacion>
      <precipitacion periodo="04">0</precipitacion>
      <precipitacion periodo="05">0</precipitacion>
      <precipitacion periodo="06">0</precipitacion>
      <precipitacion periodo="07">0</precipitacion>
      <precipitacion periodo="08">0</precipitacion>
      <precipitacion periodo="09">0</precipitacion>
      <precipitacion periodo="10">0</precipitacion>
      <precipitacion periodo="11">0</precipitacion>
      <precipitacion periodo="12">0</precipitacion>
      <precipitacion periodo="13">0</precipitacion>
      <precipitacion periodo="14">0</precipitacion>
      <precipitacion periodo="15">0</precipitacion>
      <precipitacion periodo="16">0</precipitacion>
      <precipitacion periodo="17">0</precipitacion>
      <precipitacion periodo="18">0</precipitacion>
      <precipitacion periodo="19">0</precipitacion>
      <precipitacion periodo="20">0</precipitacion>
      <precipitacion periodo="21">0</precipitacion>
      <precipitacion periodo="22">0</precipitacion>
      <precipitacion periodo="23">0</precipitacion>
      <prob_precipitacion periodo="0107">0</prob_precipitacion>
      <prob_precipitacion periodo="0713">0</prob_precipitacion>
      <prob_precipitacion periodo="1319">0</prob_precipitacion>
      <prob_precipitacion periodo="1901">0</prob_precipitacion>
      <prob_tormenta periodo="0107">0</prob_tormenta>
      <prob_tormenta periodo="0713">0</prob_tormenta>
      <prob_tormenta periodo="1319">0</prob_tormenta>
      <prob_tormenta periodo="1901">0</prob_tormenta>
      <nieve periodo="01">0</nieve>
      <nieve periodo="02">0</nieve>
      <nieve periodo="03">0</nieve>
      <nieve periodo="04">0</nieve>
      <nieve periodo="05">0</nieve>
      <nieve periodo="06">0</nieve>
      <nieve periodo="07">0</nieve>
      <nieve periodo="08">0</nieve>
      <nieve periodo="09">0</nieve>
      <nieve periodo="10">0</nieve>
      <nieve periodo="11">0</nieve>
      <nieve periodo="12">0</nieve>
      <nieve periodo="13">0</nieve>
      <nieve periodo="14">0</nieve>
      <nieve periodo="15">0</nieve>
      <nieve periodo="16">0</nieve>
      <nieve periodo="17">0</nieve>
      <nieve periodo="18">0</nieve>
      <nieve periodo="19">0</nieve>
      <nieve periodo="20">0</nieve>
      <nieve periodo="21">0</nieve>
      <nieve periodo="22">0</nieve>
      <nieve periodo="23">0</nieve>
      <prob_nieve periodo="0107">0</prob_nieve>
      <prob_nieve periodo="0713">0</prob_nieve>
      <prob_nieve periodo="1319">0</prob_nieve>
      <prob_nieve periodo="1901">0</prob_nieve>
      <temperatura periodo="02">8</temperatura>
      <temperatura periodo="03">8</temperatura>
      <temperatura periodo="04">8</temperatura>
      <temperatura periodo="05">7</temperatura>
      <temperatura periodo="06">7</temperatura>
      <temperatura periodo="07">7</temperatura>
      <temperatura periodo="08">7</temperatura>
      <temperatura periodo="09">7</temperatura>
      <temperatura periodo="10">7</temperatura>
      <temperatura periodo="11">8</temperatura>
      <temperatura periodo="12">9</temperatura>
      <temperatura periodo="13">10</temperatura>
      <temperatura periodo="14">11</temperatura>
      <temperatura periodo="15">11</temperatura>
      <temperatura periodo="16">12</temperatura>
      <temperatura periodo="17">12</temperatura>
      <temperatura periodo="18">11</temperatura>
      <temperatura periodo="19">10</temperatura>
      <temperatura periodo="20">10</temperatura>
      <temperatura periodo="21">10</temperatura>
      <temperatura periodo="22">10</temperatura>
      <temperatura periodo="23">10</temperatura>
      <sens_termica periodo="02">8</sens_termica>
      <sens_termica periodo="03">7</sens_termica>
      <sens_termica periodo="04">6</sens_termica>
      <sens_termica periodo="05">7</sens_termica>
      <sens_termica periodo="06">7</sens_termica>
      <sens_termica periodo="07">7</sens_termica>
      <sens_termica periodo="08">7</sens_termica>
      <sens_termica periodo="09">7</sens_termica>
      <sens_termica periodo="10">7</sens_termica>
      <sens_termica periodo="11">8</sens_termica>
      <sens_termica periodo="12">9</sens_termica>
      <sens_termica periodo="13">10</sens_termica>
      <sens_termica periodo="14">11</sens_termica>
      <sens_termica periodo="15">11</sens_termica>
      <sens_termica periodo="16">12</sens_termica>
      <sens_termica periodo="17">12</sens_termica>
      <sens_termica periodo="18">11</sens_termica>
      <sens_termica periodo="19">10</sens_termica>
      <sens_termica periodo="20">10</sens_termica>
      <sens_termica periodo="21">10</sens_termica>
      <sens_termica periodo="22">10</sens_termica>
      <sens_termica periodo="23">10</sens_termica>
      <humedad_relativa periodo="02">91</humedad_relativa>
      <humedad_relativa periodo="03">89</humedad_relativa>
      <humedad_relativa periodo="04">86</humedad_relativa>
      <humedad_relativa periodo="05">87</humedad_relativa>
      <humedad_relativa periodo="06">88</humedad_relativa>
      <humedad_relativa periodo="07">88</humedad_relativa>
      <humedad_relativa periodo="08">88</humedad_relativa>
      <humedad_relativa periodo="09">89</humedad_relativa>
      <humedad_relativa periodo="10">91</humedad_relativa>
      <humedad_relativa periodo="11">87</humedad_relativa>
      <humedad_relativa periodo="12">83</humedad_relativa>
      <humedad_relativa periodo="13">79</humedad_relativa>
      <humedad_relativa periodo="14">73</humedad_relativa>
      <humedad_relativa periodo="15">70</humedad_relativa>
      <humedad_relativa periodo="16">66</humedad_relativa>
      <humedad_relativa periodo="17">70</humedad_relativa>
      <humedad_relativa periodo="18">74</humedad_relativa>
      <humedad_relativa periodo="19">80</humedad_relativa>
      <humedad_relativa periodo="20">86</humedad_relativa>
      <humedad_relativa periodo="21">87</humedad_relativa>
      <humedad_relativa periodo="22">81</humedad_relativa>
      <humedad_relativa periodo="23">80</humedad_relativa>
      <viento periodo="02">
        <direccion>NE</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="02">12</racha_max>
      <viento periodo="03">
        <direccion>NE</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="03">14</racha_max>
      <viento periodo="04">
        <direccion>NE</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="04">14</racha_max>
      <viento periodo="05">
        <direccion>NE</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="05">12</racha_max>
      <viento periodo="06">
        <direccion>NE</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="06">11</racha_max>
      <viento periodo="07">
        <direccion>N</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="07">11</racha_max>
      <viento periodo="08">
        <direccion>NE</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="08">11</racha_max>
      <viento periodo="09">
        <direccion>N</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="09">11</racha_max>
      <viento periodo="10">
        <direccion>N</direccion>
        <velocidad>5</velocidad>
      </viento>
      <racha_max periodo="10">10</racha_max>
      <viento periodo="11">
        <direccion>NE</direccion>
        <velocidad>4</velocidad>
      </viento>
      <racha_max periodo="11">9</racha_max>
      <viento periodo="12">
        <direccion>NE</direccion>
        <velocidad>2</velocidad>
      </viento>
      <racha_max periodo="12">8</racha_max>
      <viento periodo="13">
        <direccion>N</direccion>
        <velocidad>2</velocidad>
      </viento>
      <racha_max periodo="13">8</racha_max>
      <viento periodo="14">
        <direccion>C</direccion>
        <velocidad>0</velocidad>
      </viento>
      <racha_max periodo="14">8</racha_max>
      <viento periodo="15">
        <direccion>N</direccion>
        <velocidad>2</velocidad>
      </viento>
      <racha_max periodo="15">9</racha_max>
      <viento periodo="16">
        <direccion>N</direccion>
        <velocidad>4</velocidad>
      </viento>
      <racha_max periodo="16">11</racha_max>
      <viento periodo="17">
        <direccion>N</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="17">11</racha_max>
      <viento periodo="18">
        <direccion>N</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="18">11</racha_max>
      <viento periodo="19">
        <direccion>N</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="19">12</racha_max>
      <viento periodo="20">
        <direccion>N</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="20">21</racha_max>
      <viento periodo="21">
        <direccion>N</direccion>
        <velocidad>14</velocidad>
      </viento>
      <racha_max periodo="21">25</racha_max>
      <viento periodo="22">
        <direccion>NE</direccion>
        <velocidad>15</velocidad>
      </viento>
      <racha_max periodo="22">23</racha_max>
      <viento periodo="23">
        <direccion>NE</direccion>
        <velocidad>15</velocidad>
      </viento>
      <racha_max periodo="23">27</racha_max>
    </dia>
    <dia fecha="2026-11-30" orto="08:17" ocaso="17:49">
      <estado_cielo periodo="00" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="01" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="02" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="03" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="04" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="05" descripcion="Cubierto">16n</estado_cielo>
      <estado_cielo periodo="06" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="07" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="08" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="09" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="10" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="11" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="12" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="13" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="14" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="15" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="16" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="17" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="18" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="19" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="20" descripcion="Despejado">11n</estado_cielo>
      <estado_cielo periodo="21" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="22" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="23" descripcion="Poco nuboso">12n</estado_cielo>
      <precipitacion periodo="00">0</precipitacion>
      <precipitacion periodo="01">0</precipitacion>
      <precipitacion periodo="02">0</precipitacion>
      <precipitacion periodo="03">0</precipitacion>
      <precipitacion periodo="04">0</precipitacion>
      <precipitacion periodo="05">0</precipitacion>
      <precipitacion periodo="06">0</precipitacion>
      <precipitacion periodo="07">0</precipitacion>
      <precipitacion periodo="08">0</precipitacion>
      <precipitacion periodo="09">0</precipitacion>
      <precipitacion periodo="10">0</precipitacion>
      <precipitacion periodo="11">0</precipitacion>
      <precipitacion periodo="12">0</precipitacion>
      <precipitacion periodo="13">0</precipitacion>
      <precipitacion periodo="14">0</precipitacion>
      <precipitacion periodo="15">0</precipitacion>
      <precipitacion periodo="16">0</precipitacion>
      <precipitacion periodo="17">0</precipitacion>
      <precipitacion periodo="18">0</precipitacion>
      <precipitacion periodo="19">0</precipitacion>
      <precipitacion periodo="20">0</precipitacion>
      <precipitacion periodo="21">0</precipitacion>
      <precipitacion periodo="22">0</precipitacion>
      <precipitacion periodo="23">0</precipitacion>
      <prob_precipitacion periodo="0107">0</prob_precipitacion>
      <prob_precipitacion periodo="0713">0</prob_precipitacion>
      <prob_precipitacion periodo="1319">0</prob_precipitacion>
      <prob_precipitacion periodo="1901">0</prob_precipitacion>
      <prob_tormenta periodo="0107">0</prob_tormenta>
      <prob_tormenta periodo="0713">0</prob_tormenta>
      <prob_tormenta periodo="1319">0</prob_tormenta>
      <prob_tormenta periodo="1901">0</prob_tormenta>
      <nieve periodo="00">0</nieve>
      <nieve periodo="01">0</nieve>
      <nieve periodo="02">0</nieve>
      <nieve periodo="03">0</nieve>
      <nieve periodo="04">0</nieve>
      <nieve periodo="05">0</nieve>
      <nieve periodo="06">0</nieve>
      <nieve periodo="07">0</nieve>
      <nieve periodo="08">0</nieve>
      <nieve periodo="09">0</nieve>
      <nieve periodo="10">0</nieve>
      <nieve periodo="11">0</nieve>
      <nieve periodo="12">0</nieve>
      <nieve periodo="13">0</nieve>
      <nieve periodo="14">0</nieve>
      <nieve periodo="15">0</nieve>
      <nieve periodo="16">0</nieve>
      <nieve periodo="17">0</nieve>
      <nieve periodo="18">0</nieve>
      <nieve periodo="19">0</nieve>
      <nieve periodo="20">0</nieve>
      <nieve periodo="21">0</nieve>
      <nieve periodo="22">0</nieve>
      <nieve periodo="23">0</nieve>
      <prob_nieve periodo="0107">0</prob_nieve>
      <prob_nieve periodo="0713">0</prob_nieve>
      <prob_nieve periodo="1319">0</prob_nieve>
      <prob_nieve periodo="1901">0</prob_nieve>
      <temperatura periodo="00">10</temperatura>
      <temperatura periodo="01">9</temperatura>
      <temperatura periodo="02">9</temperatura>
      <temperatura periodo="03">9</temperatura>
      <temperatura periodo="04">9</temperatura>
      <temperatura periodo="05">8</temperatura>
      <temperatura periodo="06">8</temperatura>
      <temperatura periodo="07">7</temperatura>
      <temperatura periodo="08">7</temperatura>
      <temperatura periodo="09">6</temperatura>
      <temperatura periodo="10">7</temperatura>
      <temperatura periodo="11">9</temperatura>
      <temperatura periodo="12">10</temperatura>
      <temperatura periodo="13">11</temperatura>
      <temperatura periodo="14">11</temperatura>
      <temperatura periodo="15">12</temperatura>
      <temperatura periodo="16">12</temperatura>
      <temperatura periodo="17">11</temperatura>
      <temperatura periodo="18">10</temperatura>
      <temperatura periodo="19">10</temperatura>
      <temperatura periodo="20">9</temperatura>
      <temperatura periodo="21">8</temperatura>
      <temperatura periodo="22">8</temperatura>
      <temperatura periodo="23">7</temperatura>
      <sens_termica periodo="00">10</sens_termica>
      <sens_termica periodo="01">6</sens_termica>
      <sens_termica periodo="02">7</sens_termica>
      <sens_termica periodo="03">6</sens_termica>
      <sens_termica periodo="04">7</sens_termica>
      <sens_termica periodo="05">5</sens_termica>
      <sens_termica periodo="06">6</sens_termica>
      <sens_termica periodo="07">5</sens_termica>
      <sens_termica periodo="08">5</sens_termica>
      <sens_termica periodo="09">3</sens_termica>
      <sens_termica periodo="10">4</sens_termica>
      <sens_termica periodo="11">7</sens_termica>
      <sens_termica periodo="12">10</sens_termica>
      <sens_termica periodo="13">11</sens_termica>
      <sens_termica periodo="14">11</sens_termica>
      <sens_termica periodo="15">12</sens_termica>
      <sens_termica periodo="16">12</sens_termica>
      <sens_termica periodo="17">11</sens_termica>
      <sens_termica periodo="18">10</sens_termica>
      <sens_termica periodo="19">10</sens_termica>
      <sens_termica periodo="20">9</sens_termica>
      <sens_termica periodo="21">8</sens_termica>
      <sens_termica periodo="22">8</sens_termica>
      <sens_termica periodo="23">7</sens_termica>
      <humedad_relativa periodo="00">81</humedad_relativa>
      <humedad_relativa periodo="01">81</humedad_relativa>
      <humedad_relativa periodo="02">82</humedad_relativa>
      <humedad_relativa periodo="03">82</humedad_relativa>
      <humedad_relativa periodo="04">81</humedad_relativa>
      <humedad_relativa periodo="05">82</humedad_relativa>
      <humedad_relativa periodo="06">83</humedad_relativa>
      <humedad_relativa periodo="07">84</humedad_relativa>
      <humedad_relativa periodo="08">85</humedad_relativa>
      <humedad_relativa periodo="09">86</humedad_relativa>
      <humedad_relativa periodo="10">81</humedad_relativa>
      <humedad_relativa periodo="11">74</humedad_relativa>
      <humedad_relativa periodo="12">70</humedad_relativa>
      <humedad_relativa periodo="13">66</humedad_relativa>
      <humedad_relativa periodo="14">64</humedad_relativa>
      <humedad_relativa periodo="15">61</humedad_relativa>
      <humedad_relativa periodo="16">57</humedad_relativa>
      <humedad_relativa periodo="17">59</humedad_relativa>
      <humedad_relativa periodo="18">63</humedad_relativa>
      <humedad_relativa periodo="19">67</humedad_relativa>
      <humedad_relativa periodo="20">71</humedad_relativa>
      <humedad_relativa periodo="21">75</humedad_relativa>
      <humedad_relativa periodo="22">77</humedad_relativa>
      <humedad_relativa periodo="23">80</humedad_relativa>
      <viento periodo="00">
        <direccion>NE</direccion>
        <velocidad>17</velocidad>
      </viento>
      <racha_max periodo="00">28</racha_max>
      <viento periodo="01">
        <direccion>NE</direccion>
        <velocidad>18</velocidad>
      </viento>
      <racha_max periodo="01">27</racha_max>
      <viento periodo="02">
        <direccion>NE</direccion>
        <velocidad>16</velocidad>
      </viento>
      <racha_max periodo="02">28</racha_max>
      <viento periodo="03">
        <direccion>NE</direccion>
        <velocidad>17</velocidad>
      </viento>
      <racha_max periodo="03">26</racha_max>
      <viento periodo="04">
        <direccion>NE</direccion>
        <velocidad>15</velocidad>
      </viento>
      <racha_max periodo="04">24</racha_max>
      <viento periodo="05">
        <direccion>NE</direccion>
        <velocidad>15</velocidad>
      </viento>
      <racha_max periodo="05">24</racha_max>
      <viento periodo="06">
        <direccion>NE</direccion>
        <velocidad>14</velocidad>
      </viento>
      <racha_max periodo="06">22</racha_max>
      <viento periodo="07">
        <direccion>NE</direccion>
        <velocidad>13</velocidad>
      </viento>
      <racha_max periodo="07">21</racha_max>
      <viento periodo="08">
        <direccion>NE</direccion>
        <velocidad>13</velocidad>
      </viento>
      <racha_max periodo="08">23</racha_max>
      <viento periodo="09">
        <direccion>NE</direccion>
        <velocidad>13</velocidad>
      </viento>
      <racha_max periodo="09">24</racha_max>
      <viento periodo="10">
        <direccion>NE</direccion>
        <velocidad>14</velocidad>
      </viento>
      <racha_max periodo="10">24</racha_max>
      <viento periodo="11">
        <direccion>NE</direccion>
        <velocidad>12</velocidad>
      </viento>
      <racha_max periodo="11">20</racha_max>
      <viento periodo="12">
        <direccion>NE</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="12">16</racha_max>
      <viento periodo="13">
        <direccion>NE</direccion>
        <velocidad>4</velocidad>
      </viento>
      <racha_max periodo="13">11</racha_max>
      <viento periodo="14">
        <direccion>SE</direccion>
        <velocidad>1</velocidad>
      </viento>
      <racha_max periodo="14">10</racha_max>
      <viento periodo="15">
        <direccion>S</direccion>
        <velocidad>3</velocidad>
      </viento>
      <racha_max periodo="15">10</racha_max>
      <viento periodo="16">
        <direccion>O</direccion>
        <velocidad>3</velocidad>
      </viento>
      <racha_max periodo="16">10</racha_max>
      <viento periodo="17">
        <direccion>O</direccion>
        <velocidad>3</velocidad>
      </viento>
      <racha_max periodo="17">7</racha_max>
      <viento periodo="18">
        <direccion>S</direccion>
        <velocidad>4</velocidad>
      </viento>
      <racha_max periodo="18">8</racha_max>
      <viento periodo="19">
        <direccion>S</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="19">7</racha_max>
      <viento periodo="20">
        <direccion>S</direccion>
        <velocidad>3</velocidad>
      </viento>
      <racha_max periodo="20">4</racha_max>
      <viento periodo="21">
        <direccion>NO</direccion>
        <velocidad>3</velocidad>
      </viento>
      <racha_max periodo="21">8</racha_max>
      <viento periodo="22">
        <direccion>NO</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="22">9</racha_max>
      <viento periodo="23">
        <direccion>N</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="23">12</racha_max>
    </dia>
    <dia fecha="2026-12-01" orto="08:18" ocaso="17:49">
      <estado_cielo periodo="00" descripcion="Nubes altas">17n</estado_cielo>
      <precipitacion periodo="00">0</precipitacion>
      <nieve periodo="00">0</nieve>
      <temperatura periodo="00">7</temperatura>
      <sens_termica periodo="00">5</sens_termica>
      <humedad_relativa periodo="00">82</humedad_relativa>
      <viento periodo="00">
        <direccion>NE</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="00">14</racha_max>
    </dia>
  </prediccion>
</root>
`,
    },
    'localidad_h_38038.xml': {
      encoding: 'latin1',
      text: `<?xml version='1.0' encoding='ISO-8859-15'?>
<root xmlns:xsd="https://www.w3.org/2001/XMLSchema" xmlns:xsi="https://www.w3.org/2001/XMLSchema-instance" id="38038" version="1.0" xsi:noNamespaceSchemaLocation="https://www.aemet.es/xsd/localidades_h.xsd">
  <origen>
    <productor>Agencia Estatal de Meteorología - AEMET. Gobierno de España</productor>
    <web>https://www.aemet.es</web>
    <enlace>https://www.aemet.es/es/eltiempo/prediccion/municipios/horas/santa-cruz-de-tenerife-id38038</enlace>
    <language>es</language>
    <copyright>© AEMET. Autorizado el uso de la información y su reproducción citando a AEMET como autora de la misma.</copyright>
    <nota_legal>https://www.aemet.es/es/nota_legal</nota_legal>
  </origen>
  <elaborado>2026-11-29T07:05:10</elaborado>
  <nombre>Santa Cruz de Tenerife</nombre>
  <provincia>Santa Cruz de Tenerife (Tenerife)</provincia>
  <prediccion>
    <dia fecha="2026-11-29" orto="07:37" ocaso="18:08">
      <estado_cielo periodo="00" descripcion="Despejado">11n</estado_cielo>
      <estado_cielo periodo="01" descripcion="Despejado">11n</estado_cielo>
      <estado_cielo periodo="02" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="03" descripcion="Despejado">11n</estado_cielo>
      <estado_cielo periodo="04" descripcion="Despejado">11n</estado_cielo>
      <estado_cielo periodo="05" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="06" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="07" descripcion="Despejado">11n</estado_cielo>
      <estado_cielo periodo="08" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="09" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="10" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="11" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="12" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="13" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="14" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="15" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="16" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="17" descripcion="Despejado">11</estado_cielo>
      <estado_cielo periodo="18" descripcion="Intervalos nubosos con lluvia escasa">43</estado_cielo>
      <estado_cielo periodo="19" descripcion="Intervalos nubosos con lluvia escasa">43n</estado_cielo>
      <estado_cielo periodo="20" descripcion="Intervalos nubosos con lluvia escasa">43n</estado_cielo>
      <estado_cielo periodo="21" descripcion="Intervalos nubosos con lluvia escasa">43n</estado_cielo>
      <estado_cielo periodo="22" descripcion="Intervalos nubosos con lluvia escasa">43n</estado_cielo>
      <estado_cielo periodo="23" descripcion="Intervalos nubosos con lluvia escasa">43n</estado_cielo>
      <precipitacion periodo="00">0</precipitacion>
      <precipitacion periodo="01">0</precipitacion>
      <precipitacion periodo="02">0</precipitacion>
      <precipitacion periodo="03">0</precipitacion>
      <precipitacion periodo="04">0</precipitacion>
      <precipitacion periodo="05">0</precipitacion>
      <precipitacion periodo="06">0</precipitacion>
      <precipitacion periodo="07">0</precipitacion>
      <precipitacion periodo="08">0</precipitacion>
      <precipitacion periodo="09">0</precipitacion>
      <precipitacion periodo="10">0</precipitacion>
      <precipitacion periodo="11">0</precipitacion>
      <precipitacion periodo="12">0</precipitacion>
      <precipitacion periodo="13">0</precipitacion>
      <precipitacion periodo="14">0</precipitacion>
      <precipitacion periodo="15">0</precipitacion>
      <precipitacion periodo="16">0</precipitacion>
      <precipitacion periodo="17">0</precipitacion>
      <precipitacion periodo="18">0.1</precipitacion>
      <precipitacion periodo="19">0.1</precipitacion>
      <precipitacion periodo="20">0.1</precipitacion>
      <precipitacion periodo="21">0.1</precipitacion>
      <precipitacion periodo="22">0.1</precipitacion>
      <precipitacion periodo="23">0.1</precipitacion>
      <prob_precipitacion periodo="0006">0</prob_precipitacion>
      <prob_precipitacion periodo="0612">5</prob_precipitacion>
      <prob_precipitacion periodo="1218">0</prob_precipitacion>
      <prob_precipitacion periodo="1800">75</prob_precipitacion>
      <prob_tormenta periodo="0006">0</prob_tormenta>
      <prob_tormenta periodo="0612">0</prob_tormenta>
      <prob_tormenta periodo="1218">0</prob_tormenta>
      <prob_tormenta periodo="1800">20</prob_tormenta>
      <nieve periodo="00">0</nieve>
      <nieve periodo="01">0</nieve>
      <nieve periodo="02">0</nieve>
      <nieve periodo="03">0</nieve>
      <nieve periodo="04">0</nieve>
      <nieve periodo="05">0</nieve>
      <nieve periodo="06">0</nieve>
      <nieve periodo="07">0</nieve>
      <nieve periodo="08">0</nieve>
      <nieve periodo="09">0</nieve>
      <nieve periodo="10">0</nieve>
      <nieve periodo="11">0</nieve>
      <nieve periodo="12">0</nieve>
      <nieve periodo="13">0</nieve>
      <nieve periodo="14">0</nieve>
      <nieve periodo="15">0</nieve>
      <nieve periodo="16">0</nieve>
      <nieve periodo="17">0</nieve>
      <nieve periodo="18">0</nieve>
      <nieve periodo="19">0</nieve>
      <nieve periodo="20">0</nieve>
      <nieve periodo="21">0</nieve>
      <nieve periodo="22">0</nieve>
      <nieve periodo="23">0</nieve>
      <prob_nieve periodo="0006">0</prob_nieve>
      <prob_nieve periodo="0612">0</prob_nieve>
      <prob_nieve periodo="1218">0</prob_nieve>
      <prob_nieve periodo="1800">0</prob_nieve>
      <temperatura periodo="01">20</temperatura>
      <temperatura periodo="02">20</temperatura>
      <temperatura periodo="03">20</temperatura>
      <temperatura periodo="04">19</temperatura>
      <temperatura periodo="05">19</temperatura>
      <temperatura periodo="06">19</temperatura>
      <temperatura periodo="07">19</temperatura>
      <temperatura periodo="08">20</temperatura>
      <temperatura periodo="09">21</temperatura>
      <temperatura periodo="10">22</temperatura>
      <temperatura periodo="11">22</temperatura>
      <temperatura periodo="12">23</temperatura>
      <temperatura periodo="13">23</temperatura>
      <temperatura periodo="14">23</temperatura>
      <temperatura periodo="15">23</temperatura>
      <temperatura periodo="16">23</temperatura>
      <temperatura periodo="17">22</temperatura>
      <temperatura periodo="18">22</temperatura>
      <temperatura periodo="19">21</temperatura>
      <temperatura periodo="20">21</temperatura>
      <temperatura periodo="21">21</temperatura>
      <temperatura periodo="22">21</temperatura>
      <temperatura periodo="23">20</temperatura>
      <sens_termica periodo="01">20</sens_termica>
      <sens_termica periodo="02">20</sens_termica>
      <sens_termica periodo="03">20</sens_termica>
      <sens_termica periodo="04">19</sens_termica>
      <sens_termica periodo="05">19</sens_termica>
      <sens_termica periodo="06">19</sens_termica>
      <sens_termica periodo="07">19</sens_termica>
      <sens_termica periodo="08">20</sens_termica>
      <sens_termica periodo="09">21</sens_termica>
      <sens_termica periodo="10">22</sens_termica>
      <sens_termica periodo="11">22</sens_termica>
      <sens_termica periodo="12">23</sens_termica>
      <sens_termica periodo="13">23</sens_termica>
      <sens_termica periodo="14">23</sens_termica>
      <sens_termica periodo="15">23</sens_termica>
      <sens_termica periodo="16">23</sens_termica>
      <sens_termica periodo="17">22</sens_termica>
      <sens_termica periodo="18">22</sens_termica>
      <sens_termica periodo="19">21</sens_termica>
      <sens_termica periodo="20">21</sens_termica>
      <sens_termica periodo="21">21</sens_termica>
      <sens_termica periodo="22">21</sens_termica>
      <sens_termica periodo="23">20</sens_termica>
      <humedad_relativa periodo="01">81</humedad_relativa>
      <humedad_relativa periodo="02">80</humedad_relativa>
      <humedad_relativa periodo="03">83</humedad_relativa>
      <humedad_relativa periodo="04">84</humedad_relativa>
      <humedad_relativa periodo="05">79</humedad_relativa>
      <humedad_relativa periodo="06">77</humedad_relativa>
      <humedad_relativa periodo="07">80</humedad_relativa>
      <humedad_relativa periodo="08">79</humedad_relativa>
      <humedad_relativa periodo="09">75</humedad_relativa>
      <humedad_relativa periodo="10">73</humedad_relativa>
      <humedad_relativa periodo="11">67</humedad_relativa>
      <humedad_relativa periodo="12">63</humedad_relativa>
      <humedad_relativa periodo="13">62</humedad_relativa>
      <humedad_relativa periodo="14">63</humedad_relativa>
      <humedad_relativa periodo="15">64</humedad_relativa>
      <humedad_relativa periodo="16">65</humedad_relativa>
      <humedad_relativa periodo="17">68</humedad_relativa>
      <humedad_relativa periodo="18">75</humedad_relativa>
      <humedad_relativa periodo="19">78</humedad_relativa>
      <humedad_relativa periodo="20">81</humedad_relativa>
      <humedad_relativa periodo="21">86</humedad_relativa>
      <humedad_relativa periodo="22">87</humedad_relativa>
      <humedad_relativa periodo="23">87</humedad_relativa>
      <viento periodo="01">
        <direccion>NE</direccion>
        <velocidad>4</velocidad>
      </viento>
      <racha_max periodo="01">7</racha_max>
      <viento periodo="02">
        <direccion>NE</direccion>
        <velocidad>5</velocidad>
      </viento>
      <racha_max periodo="02">7</racha_max>
      <viento periodo="03">
        <direccion>N</direccion>
        <velocidad>4</velocidad>
      </viento>
      <racha_max periodo="03">9</racha_max>
      <viento periodo="04">
        <direccion>NO</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="04">11</racha_max>
      <viento periodo="05">
        <direccion>NO</direccion>
        <velocidad>8</velocidad>
      </viento>
      <racha_max periodo="05">11</racha_max>
      <viento periodo="06">
        <direccion>N</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="06">15</racha_max>
      <viento periodo="07">
        <direccion>N</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="07">15</racha_max>
      <viento periodo="08">
        <direccion>N</direccion>
        <velocidad>7</velocidad>
      </viento>
      <racha_max periodo="08">10</racha_max>
      <viento periodo="09">
        <direccion>NE</direccion>
        <velocidad>6</velocidad>
      </viento>
      <racha_max periodo="09">17</racha_max>
      <viento periodo="10">
        <direccion>N</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="10">23</racha_max>
      <viento periodo="11">
        <direccion>N</direccion>
        <velocidad>15</velocidad>
      </viento>
      <racha_max periodo="11">26</racha_max>
      <viento periodo="12">
        <direccion>N</direccion>
        <velocidad>16</velocidad>
      </viento>
      <racha_max periodo="12">27</racha_max>
      <viento periodo="13">
        <direccion>N</direccion>
        <velocidad>16</velocidad>
      </viento>
      <racha_max periodo="13">26</racha_max>
      <viento periodo="14">
        <direccion>N</direccion>
        <velocidad>16</velocidad>
      </viento>
      <racha_max periodo="14">27</racha_max>
      <viento periodo="15">
        <direccion>N</direccion>
        <velocidad>16</velocidad>
      </viento>
      <racha_max periodo="15">26</racha_max>
      <viento periodo="16">
        <direccion>N</direccion>
        <velocidad>16</velocidad>
      </viento>
      <racha_max periodo="16">28</racha_max>
      <viento periodo="17">
        <direccion>N</direccion>
        <velocidad>18</velocidad>
      </viento>
      <racha_max periodo="17">30</racha_max>
      <viento periodo="18">
        <direccion>NO</direccion>
        <velocidad>20</velocidad>
      </viento>
      <racha_max periodo="18">34</racha_max>
      <viento periodo="19">
        <direccion>NO</direccion>
        <velocidad>23</velocidad>
      </viento>
      <racha_max periodo="19">34</racha_max>
      <viento periodo="20">
        <direccion>NO</direccion>
        <velocidad>15</velocidad>
      </viento>
      <racha_max periodo="20">22</racha_max>
      <viento periodo="21">
        <direccion>N</direccion>
        <velocidad>14</velocidad>
      </viento>
      <racha_max periodo="21">20</racha_max>
      <viento periodo="22">
        <direccion>N</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="22">16</racha_max>
      <viento periodo="23">
        <direccion>N</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="23">16</racha_max>
    </dia>
    <dia fecha="2026-11-30" orto="07:38" ocaso="18:08">
      <estado_cielo periodo="00" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="01" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="02" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="03" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="04" descripcion="Muy nuboso">15n</estado_cielo>
      <estado_cielo periodo="05" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="06" descripcion="Nuboso">14n</estado_cielo>
      <estado_cielo periodo="07" descripcion="Poco nuboso">12n</estado_cielo>
      <estado_cielo periodo="08" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="09" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="10" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="11" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="12" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="13" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="14" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="15" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="16" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="17" descripcion="Poco nuboso">12</estado_cielo>
      <estado_cielo periodo="18" descripcion="Intervalos nubosos">13</estado_cielo>
      <estado_cielo periodo="19" descripcion="Intervalos nubosos">13n</estado_cielo>
      <estado_cielo periodo="20" descripcion="Intervalos nubosos">13n</estado_cielo>
      <estado_cielo periodo="21" descripcion="Intervalos nubosos">13n</estado_cielo>
      <estado_cielo periodo="22" descripcion="Intervalos nubosos">13n</estado_cielo>
      <estado_cielo periodo="23" descripcion="Intervalos nubosos">13n</estado_cielo>
      <precipitacion periodo="00">0</precipitacion>
      <precipitacion periodo="01">0</precipitacion>
      <precipitacion periodo="02">0</precipitacion>
      <precipitacion periodo="03">0</precipitacion>
      <precipitacion periodo="04">0</precipitacion>
      <precipitacion periodo="05">0</precipitacion>
      <precipitacion periodo="06">Ip</precipitacion>
      <precipitacion periodo="07">0</precipitacion>
      <precipitacion periodo="08">0</precipitacion>
      <precipitacion periodo="09">0</precipitacion>
      <precipitacion periodo="10">0</precipitacion>
      <precipitacion periodo="11">0</precipitacion>
      <precipitacion periodo="12">0</precipitacion>
      <precipitacion periodo="13">0</precipitacion>
      <precipitacion periodo="14">0</precipitacion>
      <precipitacion periodo="15">0</precipitacion>
      <precipitacion periodo="16">0</precipitacion>
      <precipitacion periodo="17">0</precipitacion>
      <precipitacion periodo="18">0</precipitacion>
      <precipitacion periodo="19">0</precipitacion>
      <precipitacion periodo="20">0</precipitacion>
      <precipitacion periodo="21">0</precipitacion>
      <precipitacion periodo="22">0</precipitacion>
      <precipitacion periodo="23">0</precipitacion>
      <prob_precipitacion periodo="0006">30</prob_precipitacion>
      <prob_precipitacion periodo="0612">15</prob_precipitacion>
      <prob_precipitacion periodo="1218">0</prob_precipitacion>
      <prob_precipitacion periodo="1800">25</prob_precipitacion>
      <prob_tormenta periodo="0006">25</prob_tormenta>
      <prob_tormenta periodo="0612">15</prob_tormenta>
      <prob_tormenta periodo="1218">0</prob_tormenta>
      <prob_tormenta periodo="1800">10</prob_tormenta>
      <nieve periodo="00">0</nieve>
      <nieve periodo="01">0</nieve>
      <nieve periodo="02">0</nieve>
      <nieve periodo="03">0</nieve>
      <nieve periodo="04">0</nieve>
      <nieve periodo="05">0</nieve>
      <nieve periodo="06">0</nieve>
      <nieve periodo="07">0</nieve>
      <nieve periodo="08">0</nieve>
      <nieve periodo="09">0</nieve>
      <nieve periodo="10">0</nieve>
      <nieve periodo="11">0</nieve>
      <nieve periodo="12">0</nieve>
      <nieve periodo="13">0</nieve>
      <nieve periodo="14">0</nieve>
      <nieve periodo="15">0</nieve>
      <nieve periodo="16">0</nieve>
      <nieve periodo="17">0</nieve>
      <nieve periodo="18">0</nieve>
      <nieve periodo="19">0</nieve>
      <nieve periodo="20">0</nieve>
      <nieve periodo="21">0</nieve>
      <nieve periodo="22">0</nieve>
      <nieve periodo="23">0</nieve>
      <prob_nieve periodo="0006">0</prob_nieve>
      <prob_nieve periodo="0612">0</prob_nieve>
      <prob_nieve periodo="1218">0</prob_nieve>
      <prob_nieve periodo="1800">0</prob_nieve>
      <temperatura periodo="00">20</temperatura>
      <temperatura periodo="01">20</temperatura>
      <temperatura periodo="02">20</temperatura>
      <temperatura periodo="03">20</temperatura>
      <temperatura periodo="04">20</temperatura>
      <temperatura periodo="05">19</temperatura>
      <temperatura periodo="06">19</temperatura>
      <temperatura periodo="07">20</temperatura>
      <temperatura periodo="08">20</temperatura>
      <temperatura periodo="09">21</temperatura>
      <temperatura periodo="10">22</temperatura>
      <temperatura periodo="11">22</temperatura>
      <temperatura periodo="12">23</temperatura>
      <temperatura periodo="13">23</temperatura>
      <temperatura periodo="14">23</temperatura>
      <temperatura periodo="15">23</temperatura>
      <temperatura periodo="16">23</temperatura>
      <temperatura periodo="17">22</temperatura>
      <temperatura periodo="18">21</temperatura>
      <temperatura periodo="19">21</temperatura>
      <temperatura periodo="20">21</temperatura>
      <temperatura periodo="21">21</temperatura>
      <temperatura periodo="22">20</temperatura>
      <temperatura periodo="23">20</temperatura>
      <sens_termica periodo="00">20</sens_termica>
      <sens_termica periodo="01">20</sens_termica>
      <sens_termica periodo="02">20</sens_termica>
      <sens_termica periodo="03">20</sens_termica>
      <sens_termica periodo="04">20</sens_termica>
      <sens_termica periodo="05">19</sens_termica>
      <sens_termica periodo="06">19</sens_termica>
      <sens_termica periodo="07">20</sens_termica>
      <sens_termica periodo="08">20</sens_termica>
      <sens_termica periodo="09">21</sens_termica>
      <sens_termica periodo="10">22</sens_termica>
      <sens_termica periodo="11">22</sens_termica>
      <sens_termica periodo="12">23</sens_termica>
      <sens_termica periodo="13">23</sens_termica>
      <sens_termica periodo="14">23</sens_termica>
      <sens_termica periodo="15">23</sens_termica>
      <sens_termica periodo="16">23</sens_termica>
      <sens_termica periodo="17">22</sens_termica>
      <sens_termica periodo="18">21</sens_termica>
      <sens_termica periodo="19">21</sens_termica>
      <sens_termica periodo="20">21</sens_termica>
      <sens_termica periodo="21">21</sens_termica>
      <sens_termica periodo="22">20</sens_termica>
      <sens_termica periodo="23">20</sens_termica>
      <humedad_relativa periodo="00">82</humedad_relativa>
      <humedad_relativa periodo="01">80</humedad_relativa>
      <humedad_relativa periodo="02">77</humedad_relativa>
      <humedad_relativa periodo="03">80</humedad_relativa>
      <humedad_relativa periodo="04">81</humedad_relativa>
      <humedad_relativa periodo="05">83</humedad_relativa>
      <humedad_relativa periodo="06">85</humedad_relativa>
      <humedad_relativa periodo="07">89</humedad_relativa>
      <humedad_relativa periodo="08">85</humedad_relativa>
      <humedad_relativa periodo="09">77</humedad_relativa>
      <humedad_relativa periodo="10">73</humedad_relativa>
      <humedad_relativa periodo="11">68</humedad_relativa>
      <humedad_relativa periodo="12">66</humedad_relativa>
      <humedad_relativa periodo="13">67</humedad_relativa>
      <humedad_relativa periodo="14">67</humedad_relativa>
      <humedad_relativa periodo="15">67</humedad_relativa>
      <humedad_relativa periodo="16">70</humedad_relativa>
      <humedad_relativa periodo="17">72</humedad_relativa>
      <humedad_relativa periodo="18">75</humedad_relativa>
      <humedad_relativa periodo="19">76</humedad_relativa>
      <humedad_relativa periodo="20">77</humedad_relativa>
      <humedad_relativa periodo="21">79</humedad_relativa>
      <humedad_relativa periodo="22">79</humedad_relativa>
      <humedad_relativa periodo="23">79</humedad_relativa>
      <viento periodo="00">
        <direccion>N</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="00">14</racha_max>
      <viento periodo="01">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="01">14</racha_max>
      <viento periodo="02">
        <direccion>N</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="02">14</racha_max>
      <viento periodo="03">
        <direccion>N</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="03">13</racha_max>
      <viento periodo="04">
        <direccion>N</direccion>
        <velocidad>9</velocidad>
      </viento>
      <racha_max periodo="04">13</racha_max>
      <viento periodo="05">
        <direccion>N</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="05">15</racha_max>
      <viento periodo="06">
        <direccion>NO</direccion>
        <velocidad>11</velocidad>
      </viento>
      <racha_max periodo="06">19</racha_max>
      <viento periodo="07">
        <direccion>NO</direccion>
        <velocidad>10</velocidad>
      </viento>
      <racha_max periodo="07">19</racha_max>
      <viento periodo="08">
        <direccion>N</direccion>
        <velocidad>14</velocidad>
      </viento>
      <racha_max periodo="08">28</racha_max>
      <viento periodo="09">
        <direccion>NE</direccion>
        <velocidad>20</velocidad>
      </viento>
      <racha_max periodo="09">34</racha_max>
      <viento periodo="10">
        <direccion>NE</direccion>
        <velocidad>25</velocidad>
      </viento>
      <racha_max periodo="10">35</racha_max>
      <viento periodo="11">
        <direccion>NE</direccion>
        <velocidad>23</velocidad>
      </viento>
      <racha_max periodo="11">33</racha_max>
      <viento periodo="12">
        <direccion>NE</direccion>
        <velocidad>23</velocidad>
      </viento>
      <racha_max periodo="12">33</racha_max>
      <viento periodo="13">
        <direccion>NE</direccion>
        <velocidad>23</velocidad>
      </viento>
      <racha_max periodo="13">33</racha_max>
      <viento periodo="14">
        <direccion>NE</direccion>
        <velocidad>22</velocidad>
      </viento>
      <racha_max periodo="14">32</racha_max>
      <viento periodo="15">
        <direccion>NE</direccion>
        <velocidad>21</velocidad>
      </viento>
      <racha_max periodo="15">31</racha_max>
      <viento periodo="16">
        <direccion>NE</direccion>
        <velocidad>22</velocidad>
      </viento>
      <racha_max periodo="16">31</racha_max>
      <viento periodo="17">
        <direccion>NE</direccion>
        <velocidad>22</velocidad>
      </viento>
      <racha_max periodo="17">31</racha_max>
      <viento periodo="18">
        <direccion>NE</direccion>
        <velocidad>22</velocidad>
      </viento>
      <racha_max periodo="18">30</racha_max>
      <viento periodo="19">
        <direccion>NE</direccion>
        <velocidad>21</velocidad>
      </viento>
      <racha_max periodo="19">28</racha_max>
      <viento periodo="20">
        <direccion>NE</direccion>
        <velocidad>21</velocidad>
      </viento>
      <racha_max periodo="20">29</racha_max>
      <viento periodo="21">
        <direccion>NE</direccion>
        <velocidad>21</velocidad>
      </viento>
      <racha_max periodo="21">28</racha_max>
      <viento periodo="22">
        <direccion>NE</direccion>
        <velocidad>21</velocidad>
      </viento>
      <racha_max periodo="22">28</racha_max>
      <viento periodo="23">
        <direccion>NE</direccion>
        <velocidad>20</velocidad>
      </viento>
      <racha_max periodo="23">27</racha_max>
    </dia>
    <dia fecha="2026-12-01" orto="07:39" ocaso="18:07"/>
  </prediccion>
</root>
`,
    },
  };

/** A file's bytes as AEMET served them, or null for a name it never published. */
export function aemetFile(name: string): Buffer | null {
  const file = AEMET_FILES[name];
  return file ? Buffer.from(file.text, file.encoding) : null;
}
