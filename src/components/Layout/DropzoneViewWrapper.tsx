import React from "react";

export interface DropzoneViewWrapperProps {
  hover: boolean;
  accept: boolean;
  children: React.ReactNode;
}

const getBackground = (accept: boolean, hover: boolean): string => {
  if (!accept) return "bg-pink-100";
  return hover ? "bg-green-100" : "bg-blue-100";
};

export const DropzoneViewWrapper: React.FunctionComponent<DropzoneViewWrapperProps> = ({ hover, accept, children }) => (
  <div className={`rounded-2xl ${getBackground(accept, hover)}`} data-testid="dropzone-view-wrapper">
    <div className="p-2">
      <div className={`rounded-2xl border-2 border-dashed ie-fix-min-height ${accept ? "border-blue" : "border-pink"}`}>
        <div className="flex flex-wrap items-center" style={{ minHeight: "560px" }}>
          <div className="w-2/3 mx-auto">
            <div className="text-center">{children}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
);
