export const discoveryTargets = ["cluster", "modules", "associations", "runtimes", "images", "mpi", "virtualenvs"] as const;
export type DiscoveryTarget = typeof discoveryTargets[number];

export interface DiscoverySearchRoots {
  images?: readonly string[];
  virtualenvs?: readonly string[];
}

export interface DiscoveryResourceProfile {
  node_count: number;
  cpus_per_node: number;
  memory_mib_per_node: number;
  gres: string[];
  features: string[];
}

export interface DiscoveryPartitionSummary {
  partition: string;
  time_limit: string;
  resource_profiles: DiscoveryResourceProfile[];
}

export interface ClusterDiscovery {
  partitions: DiscoveryPartitionSummary[];
}

export interface ImageDiscovery {
  path: string;
  size_bytes: number;
}

export interface VirtualenvDiscovery {
  path: string;
  python_path: string;
}

export interface RuntimeDiscovery {
  configured_path: string;
  available: boolean;
  executable: boolean;
  resolved_path?: string;
}

export interface AssociationDiscovery {
  account: string;
  partitions: string[];
  qos: string[];
  default_qos?: string;
}

export interface ReservationDiscovery {
  name: string;
  partitions: string[];
  accounts: string[];
  users: string[];
  state?: string;
  start_time?: string;
  end_time?: string;
  flags: string[];
}

export interface DiscoveryNodeInfo {
  node_name: string;
  partition: string;
  state: string;
  cpus: {
    total: number;
  };
  memory: {
    total_mib: number;
  };
  gres: string[];
  features: string[];
}
