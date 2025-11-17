import React from 'react';
import TableArtifact from './TableArtifact';

export type ArtifactType = 'table' | 'document' | 'graph' | 'timeline' | 'grid';

export interface ArtifactData {
  type: ArtifactType;
  content: any;
  metadata?: {
    source?: string;
    title?: string;
    description?: string;
  };
}

interface ArtifactProps {
  artifact: ArtifactData;
}

/**
 * Artifact component - renders different types of data visualizations
 * Currently supports: table
 * Future: document, graph, timeline, grid
 */
const Artifact: React.FC<ArtifactProps> = ({ artifact }) => {
  switch (artifact.type) {
    case 'table':
      return (
        <TableArtifact
          results={artifact.content}
          source={artifact.metadata?.source}
          title={artifact.metadata?.title}
        />
      );

    // Future artifact types
    case 'document':
      return (
        <div className="flex items-center justify-center h-full text-muted-foreground">
          Document viewer coming soon
        </div>
      );

    case 'graph':
      return (
        <div className="flex items-center justify-center h-full text-muted-foreground">
          Graph viewer coming soon
        </div>
      );

    case 'timeline':
      return (
        <div className="flex items-center justify-center h-full text-muted-foreground">
          Timeline viewer coming soon
        </div>
      );

    case 'grid':
      return (
        <div className="flex items-center justify-center h-full text-muted-foreground">
          Grid viewer coming soon
        </div>
      );

    default:
      return (
        <div className="flex items-center justify-center h-full text-red-500">
          Unknown artifact type: {artifact.type}
        </div>
      );
  }
};

export default Artifact;
