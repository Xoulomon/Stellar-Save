/**
 * Unit tests for the Testcontainers lifecycle helpers (Issue #2270) that do
 * not require Docker: env resolution beats container startup, the Docker
 * probe honours tcp hosts and well-known sockets, and a missing Docker
 * daemon raises the typed error the global setup uses to skip the suite.
 */
import {
  DockerUnavailableError,
  TEST_POSTGRES_IMAGE,
  dockerSocketCandidates,
  hasDockerAccess,
  resolveEnvDatabaseUrl,
  startTestDatabase,
} from './testDatabase';

const mockContainerStop = jest.fn(async () => undefined);
const mockContainerStart = jest.fn(async () => ({
  getConnectionUri: () => 'postgresql://stellar:stellar_dev@localhost:32768/stellar_save_test',
  stop: mockContainerStop,
}));

const mockContainerState = { missing: false };

jest.mock('@testcontainers/postgresql', () => {
  if (mockContainerState.missing) {
    throw new Error('Cannot find module @testcontainers/postgresql');
  }
  return {
    PostgreSqlContainer: jest.fn((image: string) => {
    const chain: Record<string, unknown> = { image };
    for (const method of ['withDatabase', 'withUsername', 'withPassword'] as const) {
      chain[method] = jest.fn(() => chain);
    }
      chain.start = mockContainerStart;
      return chain;
    }),
  };
});

describe('resolveEnvDatabaseUrl', () => {
  it('returns TEST_DATABASE_URL when set (trimmed)', () => {
    expect(
      resolveEnvDatabaseUrl({ TEST_DATABASE_URL: ' postgres://x/db ' }),
    ).toBe('postgres://x/db');
  });

  it('returns undefined when unset or blank', () => {
    expect(resolveEnvDatabaseUrl({})).toBeUndefined();
    expect(resolveEnvDatabaseUrl({ TEST_DATABASE_URL: '   ' })).toBeUndefined();
  });
});

describe('hasDockerAccess', () => {
  it('trusts tcp/ssh DOCKER_HOST values', () => {
    expect(hasDockerAccess({ DOCKER_HOST: 'tcp://localhost:2375' }, () => false)).toBe(true);
    expect(hasDockerAccess({ DOCKER_HOST: 'ssh://user@host' }, () => false)).toBe(true);
  });

  it('finds a unix socket from DOCKER_HOST', () => {
    const seen: string[] = [];
    const found = hasDockerAccess({ DOCKER_HOST: 'unix:///custom/docker.sock' }, (p) => {
      seen.push(p);
      return p === '/custom/docker.sock';
    });
    expect(found).toBe(true);
    expect(seen).toContain('/custom/docker.sock');
  });

  it('reports false when no socket exists', () => {
    expect(hasDockerAccess({}, () => false)).toBe(false);
  });
});

describe('dockerSocketCandidates', () => {
  it('includes the standard locations on POSIX and none on win32', () => {
    const candidates = dockerSocketCandidates('/home/tester', 'linux');
    expect(candidates).toContain('/var/run/docker.sock');
    expect(candidates).toContain('/home/tester/.colima/default/docker.sock');
    expect(dockerSocketCandidates('/home/tester', 'win32')).toEqual([]);
  });

  it('honours an explicit unix DOCKER_HOST from the passed env', () => {
    expect(
      dockerSocketCandidates('/home/tester', 'linux', {
        DOCKER_HOST: 'unix:///custom/docker.sock',
      }),
    ).toContain('/custom/docker.sock');
    expect(dockerSocketCandidates('/home/tester', 'linux', {})).not.toContain('');
  });
});

describe('startTestDatabase', () => {
  it('uses TEST_DATABASE_URL verbatim and never starts a container', async () => {
    const handle = await startTestDatabase({ TEST_DATABASE_URL: 'postgres://env/db' });
    expect(handle).toMatchObject({ connectionUri: 'postgres://env/db', source: 'env' });
    await expect(handle.stop()).resolves.toBeUndefined();
  });

  it('throws DockerUnavailableError when neither env URL nor Docker exists', async () => {
    await expect(
      startTestDatabase({}, { dockerAvailable: () => false }),
    ).rejects.toThrow(DockerUnavailableError);
    await expect(
      startTestDatabase({}, { dockerAvailable: () => false }),
    ).rejects.toThrow(/TEST_DATABASE_URL/);
  });

  it('starts a Testcontainers PostgreSQL when Docker is available and no env URL is set', async () => {
    const handle = await startTestDatabase({}, { dockerAvailable: () => true });

    expect(handle.source).toBe('testcontainers');
    expect(handle.connectionUri).toContain('stellar_save_test');
    await handle.stop();
    expect(mockContainerStop).toHaveBeenCalledTimes(1);
  });

  it('pins an explicit, reproducible Postgres image', () => {
    expect(TEST_POSTGRES_IMAGE).toMatch(/^postgres:\d+-alpine$/);
  });
});
