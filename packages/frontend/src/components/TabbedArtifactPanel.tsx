import React, { useState, useEffect } from 'react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import Artifact, { ArtifactData } from './Artifact';
import { X } from 'lucide-react';

export interface ArtifactTab {
  id: string;
  label: string;
  artifact: ArtifactData;
  timestamp: number;
  sessionId?: string;  // Backend sessionId for re-loading tables
}

interface TabbedArtifactPanelProps {
  tabs: ArtifactTab[];
  activeTabId: string | null;
  onTabChange: (tabId: string) => void;
  onTabClose: (tabId: string) => void;
  onPanelCollapse: () => void;
}

export default function TabbedArtifactPanel({
  tabs,
  activeTabId,
  onTabChange,
  onTabClose,
  onPanelCollapse,
}: TabbedArtifactPanelProps) {
  // If no tabs, don't render anything
  if (tabs.length === 0) {
    return null;
  }

  // Ensure activeTabId is valid
  const currentActiveTab = activeTabId && tabs.find(t => t.id === activeTabId)
    ? activeTabId
    : tabs[0]?.id;

  return (
    <div className="flex flex-col h-full bg-background relative">
      {/* Collapse button */}
      <Button
        variant="ghost"
        size="icon"
        onClick={onPanelCollapse}
        className="absolute top-2 right-2 z-10 h-8 w-8"
        title="Hide panel (Ctrl/Cmd + \)"
      >
        <X className="h-4 w-4" />
      </Button>

      {/* Tabs */}
      <Tabs
        value={currentActiveTab}
        onValueChange={onTabChange}
        className="flex flex-col h-full"
      >
        <div className="border-b border-border px-4 pt-4">
          <TabsList className="bg-muted w-full justify-start h-auto p-0 gap-1">
            {tabs.map((tab) => (
              <div key={tab.id} className="relative group">
                <TabsTrigger
                  value={tab.id}
                  className="pr-8 data-[state=active]:bg-accent data-[state=active]:border-b-2 data-[state=active]:border-primary"
                >
                  <span className="max-w-[150px] truncate">{tab.label}</span>
                </TabsTrigger>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    onTabClose(tab.id);
                  }}
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6 opacity-0 group-hover:opacity-100 hover:bg-destructive/20 hover:text-destructive transition-opacity"
                  title="Close tab"
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            ))}
          </TabsList>
        </div>

        {/* Tab content */}
        <div className="flex-1 overflow-hidden">
          {tabs.map((tab) => (
            <TabsContent
              key={tab.id}
              value={tab.id}
              className="h-full mt-0 data-[state=inactive]:hidden"
            >
              <Artifact artifact={tab.artifact} />
            </TabsContent>
          ))}
        </div>
      </Tabs>
    </div>
  );
}
