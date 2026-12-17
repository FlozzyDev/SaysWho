export const notFound = (c, what) => c.json({ error: `no such ${what}` }, 404)

export const wholeNumber = (text) => (/^\d+$/.test(text) ? Number(text) : undefined)
