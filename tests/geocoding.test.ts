import { clearPlacesCache, searchPlaces } from '@/services/geocoding';

function nominatimResponse(results: unknown[], ok = true) {
  return { ok, json: async () => results } as Response;
}

const lisboa = {
  display_name: 'Lisboa, Grande Lisboa, Portugal',
  lat: '38.72',
  lon: '-9.14',
  address: { city: 'Lisboa', country: 'Portugal' },
};

describe('searchPlaces', () => {
  beforeEach(() => {
    clearPlacesCache();
    global.fetch = jest.fn() as unknown as typeof fetch;
  });

  it('busca no Nominatim em pt-BR e monta "Cidade, País"', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(nominatimResponse([lisboa]));

    await expect(searchPlaces('Lisboa')).resolves.toEqual([
      { label: 'Lisboa, Portugal', latitude: 38.72, longitude: -9.14 },
    ]);

    const [url, options] = (global.fetch as jest.Mock).mock.calls[0];
    const params = new URL(url).searchParams;
    expect(url).toMatch(/^https:\/\/nominatim\.openstreetmap\.org\/search\?/);
    expect(params.get('q')).toBe('Lisboa');
    expect(params.get('accept-language')).toBe('pt-BR');
    expect(options.headers).toEqual({ 'User-Agent': 'VagareTravelApp/1.0' });
  });

  it('usa town, village ou municipality quando não há city', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      nominatimResponse([
        { ...lisboa, address: { town: 'Sintra', country: 'Portugal' } },
        { ...lisboa, address: { village: 'Óbidos', country: 'Portugal' } },
        { ...lisboa, address: { municipality: 'Cascais', country: 'Portugal' } },
      ]),
    );

    const places = await searchPlaces('pt');

    expect(places.map((p) => p.label)).toEqual([
      'Sintra, Portugal',
      'Óbidos, Portugal',
      'Cascais, Portugal',
    ]);
  });

  it('usa o primeiro trecho do nome e omite o país quando ele é o próprio lugar', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      nominatimResponse([
        { display_name: 'Portugal', lat: '39', lon: '-8', address: { country: 'Portugal' } },
        { display_name: 'Algarve, Portugal', lat: '37', lon: '-8' },
      ]),
    );

    const places = await searchPlaces('portugal');

    expect(places.map((p) => p.label)).toEqual(['Portugal', 'Algarve']);
  });

  it('no modo "place" mantém o nome do lugar e remove repetições', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      nominatimResponse([
        {
          display_name: 'Torre de Belém, Belém, Lisboa, Portugal',
          name: 'Torre de Belém',
          lat: '38.69',
          lon: '-9.21',
          address: { city: 'Lisboa', country: 'Portugal' },
        },
        { ...lisboa, name: 'Lisboa' },
        { display_name: 'Cabo da Roca, Colares', lat: '38.78', lon: '-9.5' },
      ]),
    );

    const places = await searchPlaces('belém', { kind: 'place' });

    expect(places.map((p) => p.label)).toEqual([
      'Torre de Belém, Lisboa, Portugal',
      'Lisboa, Portugal',
      'Cabo da Roca',
    ]);
  });

  it('remove sugestões com o mesmo rótulo', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      nominatimResponse([lisboa, { ...lisboa, lat: '38.7' }]),
    );

    await expect(searchPlaces('Lisboa')).resolves.toHaveLength(1);
  });

  it('guarda em cache por tipo e texto normalizado', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(nominatimResponse([lisboa]));

    await searchPlaces('Lisboa');
    await searchPlaces('  lisboa ');
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await searchPlaces('Lisboa', { kind: 'place' });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('descarta a entrada mais antiga quando o cache enche', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(nominatimResponse([lisboa]));

    for (let i = 0; i < 51; i++) {
      await searchPlaces(`q${i}`);
    }
    await searchPlaces('q50');
    expect(global.fetch).toHaveBeenCalledTimes(51);

    await searchPlaces('q0');
    expect(global.fetch).toHaveBeenCalledTimes(52);
  });

  it('explica a falta de conexão', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new TypeError('Network request failed'));

    await expect(searchPlaces('Lisboa')).rejects.toThrow(
      'Sem conexão para buscar sugestões — digite o local e salve mesmo assim.',
    );
  });

  it('repassa o erro de cancelamento quando a busca foi abortada', async () => {
    const controller = new AbortController();
    controller.abort();
    const abortError = new Error('Aborted');
    (global.fetch as jest.Mock).mockRejectedValue(abortError);

    await expect(searchPlaces('Lisboa', { signal: controller.signal })).rejects.toBe(abortError);
  });

  it('falha quando o Nominatim responde com erro', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(nominatimResponse([], false));

    await expect(searchPlaces('Lisboa')).rejects.toThrow('Não foi possível buscar sugestões.');
  });
});
