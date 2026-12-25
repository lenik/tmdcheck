<!-- tmd: mode=preview; sidebar=outline; outline_numbering=true -->

# Demostración de funciones de tmdcheck — Notas Diarias

Bienvenido a **tmdcheck — Notas Diarias** — una aplicación y editor Todo-Markdown con vistas de *Vista previa*, **Dividida** y <u>Código</u>.

## 1. Estados de tareas y anidamiento

- [ ] Tarea pendiente — haz clic en la casilla o pulsa `Space` para cambiar de estado
  - [ ] Subtarea anidada (con sangría)
  - [x] Subtarea completada
- [x] Tarea completada
- [-] Tarea cerrada (alternar visibilidad con `Ctrl+Alt+C`)
- [/] Tarea cancelada

## 2. Tareas privadas

- [ ] Nota personal / tarea confidencial {.private}
- [ ] Haz clic en el icono de llave de una tarea privada para quitar `{.private}`, o pulsa `Ctrl+'` {.private}

## 3. Tareas programadas (haz clic en cualquier rango para editar)

- [ ] Revisión vencida (Vencida) [ started:: 2020-01-01 09:00 ] [ due:: 2020-01-01 10:00 ]
- [ ] Ejemplo en curso (Actual / Hoy) [ started:: 00:00 ] [ due:: 23:59 ]
- [ ] Hito del próximo año (Próxima / Futuro) [ started:: 2027-06-01 09:00 ] [ due:: 2027-06-01 17:00 ]
- [ ] Elemento sin programar (Sin programar)

## 4. Listas y tablas

Lista ordenada (`Ctrl+Alt+O`):

1. Primer paso
2. Segundo paso
3. Tercer paso

Lista sin ordenar (`Ctrl+Alt+U`):

- Alfa
- Beta
- Gamma

Tabla (`Ctrl+Alt+T`, clic derecho en las celdas para añadir o eliminar filas y columnas):

| Función | Atajo | Notas |
| --- | --- | --- |
| Negrita / Cursiva / Subrayado | `Ctrl+B` / `I` / `U` | Pulsa de nuevo para cancelar marcas vacías o salir del cierre |
| Alternar Privada | `Ctrl+'` | Añade o quita `{.private}` |
| Cambiar foco en vista dividida | `Ctrl+Tab` | Alterna entre Código y Vista previa |
| Editar horario | Tarea → Editar horario | Admite 12h/24h y ajustes rápidos |

## 5. Notas y archivos adjuntos

Las imágenes, audios y vídeos insertados se guardan de forma predeterminada en `${name}/` (p. ej., `overview/*` para `overview.md`).
Puedes eliminar, copiar o pegar cualquier línea, no solo las de tareas.
